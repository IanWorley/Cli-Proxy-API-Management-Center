import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AutocompleteInput } from '@/components/ui/AutocompleteInput';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { tracesApi } from '@/services/api/traces';
import { useConfigStore } from '@/stores';
import type { TraceFilters } from '@/types/traces';
import { formatDateTimeValue } from '@/utils/format';
import { getErrorMessage } from '@/utils/helpers';
import { RequestsTable, SessionsTable, ToolCallsTable } from './TraceTables';
import { useTracePages, type TracePageFetcher } from './useTracePages';
import styles from './TracesPage.module.scss';

const TRACE_TABS = ['sessions', 'requests', 'toolCalls'] as const;
type TraceTab = (typeof TRACE_TABS)[number];

const TAB_LABEL_KEYS: Record<TraceTab, string> = {
  sessions: 'traces.tab_sessions',
  requests: 'traces.tab_requests',
  toolCalls: 'traces.tab_tool_calls',
};

const NO_FILTERS: TraceFilters = { keyName: '', sessionId: '', errorsOnly: false };
const tabId = (tab: TraceTab) => `traces-tab-${tab}`;
const PANEL_ID = 'traces-panel';

function TraceTabs({ active, onChange }: { active: TraceTab; onChange: (tab: TraceTab) => void }) {
  const { t } = useTranslation();
  const buttonRefs = useRef<Partial<Record<TraceTab, HTMLButtonElement | null>>>({});

  // Arrow keys, Home and End move selection and focus, as in the other tablists of this app.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const count = TRACE_TABS.length;
    const index = TRACE_TABS.indexOf(active);
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % count;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + count) % count;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = count - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const next = TRACE_TABS[nextIndex];
    onChange(next);
    buttonRefs.current[next]?.focus();
  };

  return (
    <div className={styles.tabs} role="tablist" aria-label={t('traces.tabs_label')}>
      {TRACE_TABS.map((tab) => {
        const isActive = tab === active;
        return (
          <button
            key={tab}
            ref={(node) => {
              buttonRefs.current[tab] = node;
            }}
            type="button"
            role="tab"
            id={tabId(tab)}
            aria-selected={isActive}
            aria-controls={PANEL_ID}
            tabIndex={isActive ? 0 : -1}
            className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
            onClick={() => onChange(tab)}
            onKeyDown={handleKeyDown}
          >
            {t(TAB_LABEL_KEYS[tab])}
          </button>
        );
      })}
    </div>
  );
}

interface TraceListProps<T> {
  fetchPage: TracePageFetcher<T>;
  filters: TraceFilters;
  children: (items: T[]) => ReactNode;
}

function TraceList<T>({ fetchPage, filters, children }: TraceListProps<T>) {
  const { t, i18n } = useTranslation();
  const { state, loadOlder } = useTracePages(fetchPage, filters);
  const locale = i18n.language;

  switch (state.status) {
    case 'disconnected':
      return (
        <EmptyState
          title={t('traces.load_failed')}
          description={t('notification.connection_required')}
        />
      );
    case 'loading':
      return <div className={styles.status}>{t('common.loading')}</div>;
    case 'disabled':
      return (
        <EmptyState title={t('traces.disabled_title')} description={t('traces.disabled_desc')} />
      );
    case 'failed':
      return (
        <EmptyState
          title={t('traces.load_failed')}
          description={getErrorMessage(state.error, t('traces.load_failed'))}
        />
      );
    case 'ready': {
      const { items, nextBefore, since, source } = state.page;
      return (
        <>
          {items.length === 0 ? (
            <EmptyState title={t('traces.empty_title')} description={t('traces.empty_desc')} />
          ) : (
            children(items)
          )}
          <div className={styles.footer}>
            <span className={styles.source}>
              {since && t('traces.window_since', { since: formatDateTimeValue(since, locale) })}{' '}
              {t('traces.source', { source })}
            </span>
            {nextBefore && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadOlder()}
                loading={state.loadingOlder}
              >
                {t('traces.load_older')}
              </Button>
            )}
          </div>
        </>
      );
    }
  }
}

export function TracesPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TraceTab>('sessions');
  const [filters, setFilters] = useState<TraceFilters>(NO_FILTERS);
  const [draft, setDraft] = useState<TraceFilters>(NO_FILTERS);
  // The layout already loads the config, so suggesting key names costs no request.
  const clientKeys = useConfigStore((state) => state.config?.apiKeys);
  const keyNameOptions = [
    ...new Set((clientKeys ?? []).map((entry) => entry.name).filter(Boolean)),
  ];

  const apply = (next: TraceFilters) => {
    setDraft(next);
    setFilters(next);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    apply(draft);
  };

  const openSession = (sessionId: string) => {
    apply({ ...filters, sessionId });
    setTab('requests');
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('nav.traces')}</h1>
        <p className={styles.description}>{t('traces.description')}</p>
      </header>

      <form className={styles.filters} onSubmit={handleSubmit}>
        <AutocompleteInput
          id="traces-key-name"
          label={t('traces.filter_key_name')}
          value={draft.keyName}
          onChange={(keyName) => setDraft({ ...draft, keyName })}
          options={keyNameOptions}
          placeholder={t('traces.filter_any')}
          wrapperClassName={styles.filterField}
        />
        <Input
          id="traces-session-id"
          label={t('traces.filter_session_id')}
          value={draft.sessionId}
          onChange={(event) => setDraft({ ...draft, sessionId: event.target.value })}
          placeholder={t('traces.filter_any')}
          className={styles.sessionInput}
          autoComplete="off"
        />
        <ToggleSwitch
          checked={draft.errorsOnly}
          onChange={(errorsOnly) => apply({ ...draft, errorsOnly })}
          label={t('traces.filter_errors_only')}
        />
        <Button type="submit" size="sm">
          {t('traces.apply_filters')}
        </Button>
      </form>

      <TraceTabs active={tab} onChange={setTab} />

      <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(tab)} className={styles.panel}>
        {tab === 'sessions' && (
          <TraceList fetchPage={tracesApi.sessions} filters={filters}>
            {(sessions) => <SessionsTable sessions={sessions} onOpenSession={openSession} />}
          </TraceList>
        )}
        {tab === 'requests' && (
          <TraceList fetchPage={tracesApi.requests} filters={filters}>
            {(requests) => <RequestsTable requests={requests} />}
          </TraceList>
        )}
        {tab === 'toolCalls' && (
          <TraceList fetchPage={tracesApi.toolCalls} filters={filters}>
            {(rows) => <ToolCallsTable rows={rows} />}
          </TraceList>
        )}
      </div>
    </div>
  );
}
