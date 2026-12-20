import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronDown, IconChevronUp } from '@/components/ui/icons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import type {
  TraceRequest,
  TraceSessionSummary,
  TraceTimestamp,
  TraceToolCall,
  TraceToolCallRow,
} from '@/types/traces';
import { formatCompactNumber, formatDateTimeValue } from '@/utils/format';
import styles from './TracesPage.module.scss';

const EMPTY_VALUE = '—';
const ICON_SIZE = 14;

/** Shows an empty server value as a dash so blank cells are not mistaken for missing data. */
const orDash = (value: string) => value || EMPTY_VALUE;

function useTraceFormat() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const latencyFormat = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'millisecond',
    unitDisplay: 'narrow',
  });
  return {
    t,
    time: (value: TraceTimestamp | null) =>
      value === null ? EMPTY_VALUE : formatDateTimeValue(value, locale),
    latency: (ms: number) => latencyFormat.format(ms),
    tokens: formatCompactNumber,
  };
}

function Mono({ value }: { value: string }) {
  return (
    <code className={styles.mono} title={value || undefined}>
      {orDash(value)}
    </code>
  );
}

function Badge({ tone, children }: { tone: 'error' | 'warning' | 'success'; children: string }) {
  return <span className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}

/** Arguments can be whole file contents, so they start collapsed; truncation shows while closed. */
export function ToolArguments({ text, truncated }: { text: string; truncated: boolean }) {
  const { t } = useTranslation();
  if (!text) return <span className={styles.muted}>{EMPTY_VALUE}</span>;
  return (
    <details className={styles.arguments}>
      <summary>
        {t('traces.show_arguments')}
        {truncated && <Badge tone="warning">{t('traces.truncated')}</Badge>}
      </summary>
      <pre className={styles.argumentsText}>{text}</pre>
    </details>
  );
}

const SESSION_COLUMNS = [
  'col_session',
  'col_keys',
  'col_apps',
  'col_last_activity',
  'col_requests',
  'col_errors',
  'col_tool_calls',
] as const;

export function SessionsTable({
  sessions,
  onOpenSession,
}: {
  sessions: TraceSessionSummary[];
  onOpenSession: (sessionId: string) => void;
}) {
  const format = useTraceFormat();
  const { t } = format;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {SESSION_COLUMNS.map((column) => (
            <TableHead key={column}>{t(`traces.${column}`)}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sessions.map((session) => (
          <TableRow key={session.sessionId}>
            <TableCell>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => onOpenSession(session.sessionId)}
                aria-label={t('traces.open_session', { session: session.sessionId })}
              >
                <Mono value={session.sessionId} />
              </button>
            </TableCell>
            <TableCell>{orDash(session.keyNames.join(', '))}</TableCell>
            <TableCell>{orDash(session.clientApps.join(', '))}</TableCell>
            <TableCell>{format.time(session.lastStartedAt)}</TableCell>
            <TableCell>{session.requestCount}</TableCell>
            <TableCell>
              {session.errorCount > 0 ? (
                <Badge tone="error">{String(session.errorCount)}</Badge>
              ) : (
                session.errorCount
              )}
            </TableCell>
            <TableCell>{session.toolCallCount}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RequestToolCalls({ toolCalls }: { toolCalls: TraceToolCall[] }) {
  const { t } = useTranslation();
  return (
    <ul className={styles.toolCallList}>
      {toolCalls.map((call, index) => (
        <li key={`${index}:${call.kind}:${call.callId}`} className={styles.toolCallItem}>
          <Badge tone={call.kind === 'call' ? 'success' : 'warning'}>
            {t(call.kind === 'call' ? 'traces.kind_call' : 'traces.kind_result')}
          </Badge>
          <span className={styles.toolName}>{orDash(call.name)}</span>
          <Mono value={call.callId} />
          {call.isError && <Badge tone="error">{t('traces.tool_error')}</Badge>}
          <ToolArguments text={call.arguments} truncated={call.truncated} />
        </li>
      ))}
    </ul>
  );
}

const REQUEST_COLUMNS = [
  'col_tool_calls',
  'col_started',
  'col_session',
  'col_key',
  'col_model',
  'col_provider',
  'col_status',
  'col_latency',
  'col_tokens',
] as const;

function RequestRow({ request }: { request: TraceRequest }) {
  const format = useTraceFormat();
  const { t } = format;
  const [expanded, setExpanded] = useState(false);
  const detailsId = `trace-request-${request.requestId}`;
  const toolCallCount = request.toolCalls.length;
  const showExtraTokens = request.cachedTokens > 0 || request.reasoningTokens > 0;
  const modelChanged = request.servedModel && request.servedModel !== request.requestedModel;

  return (
    <Fragment>
      <TableRow selected={expanded}>
        <TableCell>
          {toolCallCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              aria-controls={detailsId}
              aria-label={t(expanded ? 'traces.collapse_request' : 'traces.expand_request', {
                total: toolCallCount,
              })}
            >
              {expanded ? <IconChevronUp size={ICON_SIZE} /> : <IconChevronDown size={ICON_SIZE} />}
              <span>{toolCallCount}</span>
            </Button>
          )}
        </TableCell>
        <TableCell>{format.time(request.startedAt)}</TableCell>
        <TableCell>
          <Mono value={request.sessionId} />
        </TableCell>
        <TableCell>{request.keyName || t('traces.unnamed_key')}</TableCell>
        <TableCell>
          <div>{orDash(request.requestedModel)}</div>
          {modelChanged && (
            <div className={styles.muted}>
              {t('traces.served_model', { model: request.servedModel })}
            </div>
          )}
        </TableCell>
        <TableCell>{orDash(request.provider)}</TableCell>
        <TableCell>
          {request.failed ? (
            <Badge tone="error">
              {t('traces.failed_status', { status: request.statusCode || EMPTY_VALUE })}
            </Badge>
          ) : (
            request.statusCode || EMPTY_VALUE
          )}
        </TableCell>
        <TableCell>
          <div>{format.latency(request.latencyMs)}</div>
          <div className={styles.muted}>
            {t('traces.ttft', { value: format.latency(request.ttftMs) })}
          </div>
        </TableCell>
        <TableCell>
          <div>
            {t('traces.tokens_in_out', {
              input: format.tokens(request.inputTokens),
              output: format.tokens(request.outputTokens),
            })}
          </div>
          {showExtraTokens && (
            <div className={styles.muted}>
              {t('traces.tokens_extra', {
                cached: format.tokens(request.cachedTokens),
                reasoning: format.tokens(request.reasoningTokens),
              })}
            </div>
          )}
        </TableCell>
      </TableRow>
      {expanded && (
        <TableRow id={detailsId} className={styles.detailsRow}>
          <TableCell colSpan={REQUEST_COLUMNS.length}>
            <RequestToolCalls toolCalls={request.toolCalls} />
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

export function RequestsTable({ requests }: { requests: TraceRequest[] }) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {REQUEST_COLUMNS.map((column) => (
            <TableHead key={column}>{t(`traces.${column}`)}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => (
          <RequestRow key={request.requestId} request={request} />
        ))}
      </TableBody>
    </Table>
  );
}

const TOOL_CALL_COLUMNS = [
  'col_tool',
  'col_arguments',
  'col_result',
  'col_call_request',
  'col_result_request',
] as const;

export function ToolCallsTable({ rows }: { rows: TraceToolCallRow[] }) {
  const format = useTraceFormat();
  const { t } = format;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {TOOL_CALL_COLUMNS.map((column) => (
            <TableHead key={column}>{t(`traces.${column}`)}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
          // Pages only append, so the index is stable; call ids alone can repeat or be empty.
          <TableRow key={`${index}:${row.callRequestId}:${row.resultRequestId}:${row.callId}`}>
            <TableCell>
              <div className={styles.toolName}>{orDash(row.name)}</div>
              <Mono value={row.callId} />
            </TableCell>
            <TableCell>
              <ToolArguments text={row.arguments} truncated={row.truncated} />
            </TableCell>
            <TableCell>
              <div className={styles.badges}>
                <Badge tone={row.matched ? 'success' : 'warning'}>
                  {t(row.matched ? 'traces.matched' : 'traces.unmatched')}
                </Badge>
                {row.isError && <Badge tone="error">{t('traces.tool_error')}</Badge>}
              </div>
            </TableCell>
            <TableCell>
              <Mono value={row.callRequestId} />
              <div className={styles.muted}>{format.time(row.callStartedAt)}</div>
            </TableCell>
            <TableCell>
              <Mono value={row.resultRequestId} />
              <div className={styles.muted}>{format.time(row.resultStartedAt)}</div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
