import { describe, expect, test } from 'bun:test';
import {
  TraceFormatError,
  buildTraceQuery,
  isTracesDisabledError,
  parseTracePage,
  parseTraceRequest,
  parseTraceSessionSummary,
  parseTraceToolCallRow,
} from '../src/services/api/traces';
import sessionsResponse from './fixtures/traces/sessions.json';
import requestsResponse from './fixtures/traces/requests.json';
import toolCallsResponse from './fixtures/traces/tool-calls.json';

// Captured from a live proxy run; the session that made one get_weather call and its result.
const SESSION_ID = '31c005ed-3eeb-47c1-a368-61a59e6453ac';
const CALL_REQUEST_ID = '176532a0-ce7e-434e-a69f-9eb6751fdec0';
const RESULT_REQUEST_ID = '774f62d4-338b-414f-ae56-15a267a59cf7';

const clone = <T>(value: T): T => structuredClone(value);
const firstToolCallRow = () => clone(toolCallsResponse.items[0]);

describe('trace response parsing', () => {
  test('reads a sessions page from the server', () => {
    const page = parseTracePage(sessionsResponse, parseTraceSessionSummary);
    expect(page.source).toBe('postgres');
    expect(page.nextBefore).toBeNull();
    expect(page.items[1]).toEqual({
      sessionId: SESSION_ID,
      keyNames: ['laptop-claude-code'],
      clientApps: ['trace-pr5-driver'],
      firstStartedAt: '2026-12-20T02:45:44.833017Z',
      lastStartedAt: '2026-12-20T02:45:46.303635Z',
      requestCount: 2,
      errorCount: 0,
      toolCallCount: 1,
    });
  });

  test('reads requests with the tool calls and results they carried', () => {
    const page = parseTracePage(requestsResponse, parseTraceRequest);
    expect(page.source).toBe('file');
    const [resultRequest, callRequest] = page.items;
    expect(callRequest.requestId).toBe(CALL_REQUEST_ID);
    expect(callRequest.latencyMs).toBe(requestsResponse.items[1].latency_ms);
    expect(callRequest.toolCalls).toEqual([
      {
        kind: 'call',
        callId: 'call_5c79c08761d74a13933cabdb220eba3c',
        name: 'get_weather',
        arguments: '{"city":"Paris"}',
        truncated: false,
        isError: false,
      },
    ]);
    expect(resultRequest.toolCalls[0]).toMatchObject({ kind: 'result', name: '', arguments: '' });
  });

  test('reads a matched tool call row and an unmatched one whose result side is null', () => {
    const matched = parseTracePage(toolCallsResponse, parseTraceToolCallRow).items[0];
    expect(matched).toMatchObject({
      callRequestId: CALL_REQUEST_ID,
      resultRequestId: RESULT_REQUEST_ID,
      resultStartedAt: '2026-12-20T02:45:46.303635Z',
      matched: true,
    });

    const unmatched = parseTraceToolCallRow(
      { ...firstToolCallRow(), result_request_id: '', result_started_at: null, matched: false },
      'row'
    );
    expect(unmatched.resultRequestId).toBe('');
    expect(unmatched.resultStartedAt).toBeNull();
    expect(unmatched.callStartedAt).toBe('2026-12-20T02:45:44.833017Z');
    expect(unmatched.matched).toBe(false);
  });

  test('keeps the next page cursor exactly as sent, so no row at a shared time is skipped', () => {
    const cursor = '2026-12-20T02:46:14.799473Z';
    const page = parseTracePage(
      { ...clone(requestsResponse), next_before: cursor },
      parseTraceRequest
    );
    expect(page.nextBefore).toBe(cursor);
  });

  const sessionsWith = (fields: Record<string, unknown>) => ({
    ...clone(sessionsResponse),
    items: [{ ...sessionsResponse.items[0], ...fields }],
  });
  const requestsWith = (fields: Record<string, unknown>) => ({
    ...clone(requestsResponse),
    items: [{ ...requestsResponse.items[1], ...fields }],
  });
  const toolCallsWith = (fields: Record<string, unknown>) => ({
    ...clone(toolCallsResponse),
    items: [{ ...firstToolCallRow(), ...fields }],
  });
  const parseSessions = (raw: unknown) => parseTracePage(raw, parseTraceSessionSummary);
  const parseRequests = (raw: unknown) => parseTracePage(raw, parseTraceRequest);
  const parseToolCalls = (raw: unknown) => parseTracePage(raw, parseTraceToolCallRow);

  // Each case breaks one field of an otherwise valid live payload.
  const malformed: Array<[string, unknown, (raw: unknown) => unknown]> = [
    ['an unknown source', { ...clone(sessionsResponse), source: 'redis' }, parseSessions],
    ['items that are not a list', { ...clone(sessionsResponse), items: null }, parseSessions],
    [
      'a cursor that is not a time',
      { ...clone(sessionsResponse), next_before: 'soon' },
      parseSessions,
    ],
    ['a count sent as text', sessionsWith({ error_count: '1' }), parseSessions],
    ['a negative token count', requestsWith({ input_tokens: -1 }), parseRequests],
    ['a null started_at', requestsWith({ started_at: null }), parseRequests],
    [
      'an unknown tool call kind',
      requestsWith({ tool_calls: [{ ...requestsResponse.items[1].tool_calls[0], kind: 'reply' }] }),
      parseRequests,
    ],
    [
      'a call time that is neither a time nor null',
      toolCallsWith({ call_started_at: '' }),
      parseToolCalls,
    ],
  ];

  test('accepts the unmodified payloads the malformed cases start from', () => {
    expect(() => parseSessions(sessionsWith({}))).not.toThrow();
    expect(() => parseRequests(requestsWith({}))).not.toThrow();
    expect(() => parseToolCalls(toolCallsWith({}))).not.toThrow();
  });

  test.each(malformed)('rejects a page with %s', (_case, raw, parse) => {
    expect(() => parse(raw)).toThrow(TraceFormatError);
  });
});

describe('trace window', () => {
  const page = (extra: Record<string, unknown>) =>
    parseTracePage(
      { items: [], next_before: '', source: 'file', ...extra },
      parseTraceSessionSummary
    );

  test('keeps the window start the server echoes', () => {
    expect(page({ since: '2026-12-19T02:46:14.799473Z' }).since).toBe(
      '2026-12-19T02:46:14.799473Z'
    );
  });

  test('accepts a server that sends no window', () => {
    expect(page({}).since).toBeNull();
  });

  test('rejects a window start that is not a time', () => {
    expect(() => page({ since: 'yesterday' })).toThrow('response.since');
  });
});

describe('trace filters', () => {
  test('sends only the filters that are set', () => {
    const query = buildTraceQuery(
      { keyName: ' laptop-claude-code ', sessionId: SESSION_ID, errorsOnly: true },
      { before: '2026-12-20T02:46:14.799473Z', since: '2026-12-19T02:46:14.799473Z' }
    );
    expect(Object.fromEntries(query)).toEqual({
      key_name: 'laptop-claude-code',
      session_id: SESSION_ID,
      errors: 'true',
      before: '2026-12-20T02:46:14.799473Z',
      // An older page reuses the first page's window, so paging never moves its start.
      since: '2026-12-19T02:46:14.799473Z',
    });

    expect(
      buildTraceQuery({ keyName: '  ', sessionId: '', errorsOnly: false }, null).toString()
    ).toBe('');
  });
});

describe('traces disabled detection', () => {
  const apiError = (status: number, message: string) =>
    Object.assign(new Error(message), { status });

  test('recognizes the 404 that names the traces config section', () => {
    expect(
      isTracesDisabledError(
        apiError(
          404,
          'agent traces are disabled; enable observability.traces.file or observability.traces.postgres and restart'
        )
      )
    ).toBe(true);
  });

  test('treats other failures as errors to show', () => {
    expect(isTracesDisabledError(apiError(404, 'page not found'))).toBe(false);
    expect(isTracesDisabledError(apiError(400, 'before must be an RFC 3339 time'))).toBe(false);
  });
});
