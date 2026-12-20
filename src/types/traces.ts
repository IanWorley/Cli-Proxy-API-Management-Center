/** Agent trace rows read from `/observability/traces/*`, normalized to camelCase. */

export const TRACE_SOURCES = ['postgres', 'file'] as const;
/** The trace store the server read from. */
export type TraceSource = (typeof TRACE_SOURCES)[number];

export const TRACE_TOOL_CALL_KINDS = ['call', 'result'] as const;
/** `call` is a tool invocation the model asked for; `result` is the client's answer. */
export type TraceToolCallKind = (typeof TRACE_TOOL_CALL_KINDS)[number];

/** Times are RFC 3339 strings, checked to parse as dates. */
export type TraceTimestamp = string;

export interface TraceSessionSummary {
  sessionId: string;
  keyNames: string[];
  clientApps: string[];
  firstStartedAt: TraceTimestamp;
  lastStartedAt: TraceTimestamp;
  requestCount: number;
  errorCount: number;
  toolCallCount: number;
}

export interface TraceToolCall {
  kind: TraceToolCallKind;
  callId: string;
  /** Empty on a result when the client protocol does not repeat it. */
  name: string;
  /** Raw JSON text, empty on a result. */
  arguments: string;
  truncated: boolean;
  isError: boolean;
}

export interface TraceRequest {
  requestId: string;
  sessionId: string;
  parentSessionId: string;
  keyName: string;
  clientApp: string;
  clientProtocol: string;
  requestedModel: string;
  servedModel: string;
  provider: string;
  /** 0 when the server does not know the status. */
  statusCode: number;
  failed: boolean;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
  latencyMs: number;
  ttftMs: number;
  startedAt: TraceTimestamp;
  toolCalls: TraceToolCall[];
}

/** One tool call joined to its result; the side a row lacks has an empty id and a null time. */
export interface TraceToolCallRow {
  sessionId: string;
  callId: string;
  name: string;
  arguments: string;
  truncated: boolean;
  callRequestId: string;
  callStartedAt: TraceTimestamp | null;
  resultRequestId: string;
  resultStartedAt: TraceTimestamp | null;
  isError: boolean;
  matched: boolean;
}

export interface TracePage<T> {
  items: T[];
  /** Cursor for the next older page; null on the last page. */
  nextBefore: TraceTimestamp | null;
  /** Start of the time window the server read; null from a server that predates windows. */
  since: TraceTimestamp | null;
  source: TraceSource;
}

/** Where an older page starts: below the last row, inside the first page's window. */
export interface TraceCursor {
  before: TraceTimestamp;
  since: TraceTimestamp | null;
}

export interface TraceFilters {
  keyName: string;
  sessionId: string;
  errorsOnly: boolean;
}
