/** Read-only agent trace endpoints. Responses are parsed strictly into `@/types/traces`. */
import type {
  TraceCursor,
  TraceFilters,
  TracePage,
  TraceRequest,
  TraceSessionSummary,
  TraceTimestamp,
  TraceToolCall,
  TraceToolCallRow,
} from '@/types/traces';
import { TRACE_SOURCES, TRACE_TOOL_CALL_KINDS } from '@/types/traces';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import { parseTimestamp } from '@/utils/timestamp';
import { apiClient } from './client';

const TRACES_PATH = '/observability/traces';
const HTTP_NOT_FOUND = 404;
/** The server names this config section only when traces are disabled, not for an unknown route. */
const TRACES_CONFIG_SECTION = 'observability.traces';

/** A trace response that does not match the server contract. */
export class TraceFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TraceFormatError';
  }
}

type Fields = Record<string, unknown>;

const fail = (path: string, expected: string): never => {
  throw new TraceFormatError(`${path} must be ${expected}`);
};

const readRecord = (raw: unknown, path: string): Fields =>
  isRecord(raw) ? raw : fail(path, 'an object');

const readString = (fields: Fields, key: string, path: string): string => {
  const value = fields[key];
  return typeof value === 'string' ? value : fail(`${path}.${key}`, 'a string');
};

const readBoolean = (fields: Fields, key: string, path: string): boolean => {
  const value = fields[key];
  return typeof value === 'boolean' ? value : fail(`${path}.${key}`, 'a boolean');
};

/** Counts, status codes, and durations are all non-negative whole numbers. */
const readCount = (fields: Fields, key: string, path: string): number => {
  const value = fields[key];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : fail(`${path}.${key}`, 'a non-negative integer');
};

const readTime = (fields: Fields, key: string, path: string): TraceTimestamp => {
  const value = fields[key];
  return typeof value === 'string' && parseTimestamp(value) !== null
    ? value
    : fail(`${path}.${key}`, 'an RFC 3339 time');
};

const readOptionalTime = (fields: Fields, key: string, path: string): TraceTimestamp | null =>
  fields[key] === null ? null : readTime(fields, key, path);

const readList = <T>(
  fields: Fields,
  key: string,
  path: string,
  parseItem: (raw: unknown, itemPath: string) => T
): T[] => {
  const value = fields[key];
  if (!Array.isArray(value)) return fail(`${path}.${key}`, 'a list');
  return value.map((item, index) => parseItem(item, `${path}.${key}[${index}]`));
};

const parseStringItem = (raw: unknown, path: string): string =>
  typeof raw === 'string' ? raw : fail(path, 'a string');

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  allowed.some((option) => option === value);

const readOneOf = <T extends string>(
  fields: Fields,
  key: string,
  path: string,
  allowed: readonly T[]
): T => {
  const value = fields[key];
  return isOneOf(allowed, value) ? value : fail(`${path}.${key}`, `one of ${allowed.join(', ')}`);
};

export function parseTraceSessionSummary(raw: unknown, path: string): TraceSessionSummary {
  const fields = readRecord(raw, path);
  return {
    sessionId: readString(fields, 'session_id', path),
    keyNames: readList(fields, 'key_names', path, parseStringItem),
    clientApps: readList(fields, 'client_apps', path, parseStringItem),
    firstStartedAt: readTime(fields, 'first_started_at', path),
    lastStartedAt: readTime(fields, 'last_started_at', path),
    requestCount: readCount(fields, 'request_count', path),
    errorCount: readCount(fields, 'error_count', path),
    toolCallCount: readCount(fields, 'tool_call_count', path),
  };
}

function parseTraceToolCall(raw: unknown, path: string): TraceToolCall {
  const fields = readRecord(raw, path);
  return {
    kind: readOneOf(fields, 'kind', path, TRACE_TOOL_CALL_KINDS),
    callId: readString(fields, 'call_id', path),
    name: readString(fields, 'name', path),
    arguments: readString(fields, 'arguments', path),
    truncated: readBoolean(fields, 'truncated', path),
    isError: readBoolean(fields, 'is_error', path),
  };
}

export function parseTraceRequest(raw: unknown, path: string): TraceRequest {
  const fields = readRecord(raw, path);
  return {
    requestId: readString(fields, 'request_id', path),
    sessionId: readString(fields, 'session_id', path),
    parentSessionId: readString(fields, 'parent_session_id', path),
    keyName: readString(fields, 'key_name', path),
    clientApp: readString(fields, 'client_app', path),
    clientProtocol: readString(fields, 'client_protocol', path),
    requestedModel: readString(fields, 'requested_model', path),
    servedModel: readString(fields, 'served_model', path),
    provider: readString(fields, 'provider', path),
    statusCode: readCount(fields, 'status_code', path),
    failed: readBoolean(fields, 'failed', path),
    inputTokens: readCount(fields, 'input_tokens', path),
    outputTokens: readCount(fields, 'output_tokens', path),
    cachedTokens: readCount(fields, 'cached_tokens', path),
    reasoningTokens: readCount(fields, 'reasoning_tokens', path),
    latencyMs: readCount(fields, 'latency_ms', path),
    ttftMs: readCount(fields, 'ttft_ms', path),
    startedAt: readTime(fields, 'started_at', path),
    toolCalls: readList(fields, 'tool_calls', path, parseTraceToolCall),
  };
}

export function parseTraceToolCallRow(raw: unknown, path: string): TraceToolCallRow {
  const fields = readRecord(raw, path);
  return {
    sessionId: readString(fields, 'session_id', path),
    callId: readString(fields, 'call_id', path),
    name: readString(fields, 'name', path),
    arguments: readString(fields, 'arguments', path),
    truncated: readBoolean(fields, 'truncated', path),
    callRequestId: readString(fields, 'call_request_id', path),
    callStartedAt: readOptionalTime(fields, 'call_started_at', path),
    resultRequestId: readString(fields, 'result_request_id', path),
    resultStartedAt: readOptionalTime(fields, 'result_started_at', path),
    isError: readBoolean(fields, 'is_error', path),
    matched: readBoolean(fields, 'matched', path),
  };
}

export function parseTracePage<T>(
  raw: unknown,
  parseItem: (raw: unknown, path: string) => T
): TracePage<T> {
  const path = 'response';
  const fields = readRecord(raw, path);
  // The server sends an empty string on the last page.
  const nextBefore =
    readString(fields, 'next_before', path) === '' ? null : readTime(fields, 'next_before', path);
  return {
    items: readList(fields, 'items', path, parseItem),
    nextBefore,
    since: fields.since === undefined ? null : readTime(fields, 'since', path),
    source: readOneOf(fields, 'source', path, TRACE_SOURCES),
  };
}

/** Query parameters for one page; empty filters are left out so the server applies none. */
export function buildTraceQuery(filters: TraceFilters, cursor: TraceCursor | null) {
  const params = new URLSearchParams();
  const keyName = filters.keyName.trim();
  const sessionId = filters.sessionId.trim();
  if (keyName) params.set('key_name', keyName);
  if (sessionId) params.set('session_id', sessionId);
  if (filters.errorsOnly) params.set('errors', 'true');
  if (cursor) {
    params.set('before', cursor.before);
    // Resending the first page's window keeps its start fixed while paging.
    if (cursor.since) params.set('since', cursor.since);
  }
  return params;
}

/** The server answers every trace endpoint with 404 naming the config section while traces are off. */
export function isTracesDisabledError(error: unknown): boolean {
  return (
    isRecord(error) &&
    error.status === HTTP_NOT_FOUND &&
    getErrorMessage(error).includes(TRACES_CONFIG_SECTION)
  );
}

const fetchPage =
  <T>(endpoint: string, parseItem: (raw: unknown, path: string) => T) =>
  async (filters: TraceFilters, cursor: TraceCursor | null): Promise<TracePage<T>> => {
    const raw = await apiClient.get<unknown>(`${TRACES_PATH}/${endpoint}`, {
      params: buildTraceQuery(filters, cursor),
    });
    return parseTracePage(raw, parseItem);
  };

export const tracesApi = {
  sessions: fetchPage('sessions', parseTraceSessionSummary),
  requests: fetchPage('requests', parseTraceRequest),
  toolCalls: fetchPage('tool-calls', parseTraceToolCallRow),
};
