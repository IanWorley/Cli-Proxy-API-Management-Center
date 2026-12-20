import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiClient } from '@/services/api/client';
import { isTracesDisabledError } from '@/services/api/traces';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { TraceFilters, TracePage, TraceTimestamp } from '@/types/traces';
import { getErrorMessage } from '@/utils/helpers';
import { createTraceLoader, type TraceLoader } from './traceLoader';

export type TracePageFetcher<T> = (
  filters: TraceFilters,
  before: TraceTimestamp | null
) => Promise<TracePage<T>>;

export type TraceListState<T> =
  | { status: 'disconnected' }
  | { status: 'loading' }
  | { status: 'disabled' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; page: TracePage<T>; loadingOlder: boolean };

/**
 * Loads the newest page for one tab and filter set, then appends older pages on request. A new
 * filter set, a header refresh, or unmount starts a fresh listing and drops the old one's responses.
 */
export function useTracePages<T>(fetchPage: TracePageFetcher<T>, filters: TraceFilters) {
  const { t } = useTranslation();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [state, setState] = useState<TraceListState<T>>({ status: 'loading' });
  const [refreshCount, setRefreshCount] = useState(0);
  const loaderRef = useRef<TraceLoader | null>(null);

  const refresh = useCallback(() => setRefreshCount((count) => count + 1), []);
  useHeaderRefresh(refresh, connected);

  useEffect(() => {
    if (!connected) {
      setState({ status: 'disconnected' });
      return;
    }
    const loader = createTraceLoader({
      getConnectionRevision: () => apiClient.getConnectionRevision(),
    });
    loaderRef.current = loader;
    setState({ status: 'loading' });
    void loader
      .load(() => fetchPage(filters, null))
      .then((result) => {
        if (result.status === 'obsolete') return;
        if (result.status === 'failed') {
          setState(
            isTracesDisabledError(result.error)
              ? { status: 'disabled' }
              : { status: 'failed', error: result.error }
          );
          return;
        }
        setState({ status: 'ready', page: result.value, loadingOlder: false });
      });
    return () => loader.dispose();
  }, [connected, fetchPage, filters, refreshCount]);

  const loadOlder = async () => {
    const loader = loaderRef.current;
    if (!loader || state.status !== 'ready' || state.loadingOlder || !state.page.nextBefore) return;
    const before = state.page.nextBefore;
    setState({ ...state, loadingOlder: true });
    const result = await loader.load(() => fetchPage(filters, before));
    if (result.status === 'obsolete') return;
    if (result.status === 'failed') {
      // Keep the rows already shown; the failure is reported without replacing them.
      setState((current) =>
        current.status === 'ready' ? { ...current, loadingOlder: false } : current
      );
      showNotification(getErrorMessage(result.error, t('traces.load_failed')), 'error');
      return;
    }
    setState((current) =>
      current.status === 'ready'
        ? {
            status: 'ready',
            page: { ...result.value, items: [...current.page.items, ...result.value.items] },
            loadingOlder: false,
          }
        : current
    );
  };

  return { state, loadOlder };
}
