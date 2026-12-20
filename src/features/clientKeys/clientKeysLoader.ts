import type { ClientApiKey } from '@/types/config';

export type ClientKeysLoadResult =
  | { status: 'loaded'; keys: ClientApiKey[] }
  | { status: 'failed'; error: unknown }
  | { status: 'obsolete' };

export type ClientKeysMutationResult =
  { status: 'done' } | { status: 'failed'; error: unknown } | { status: 'obsolete' };

export type ClientKeysLoaderDeps = {
  list: () => Promise<ClientApiKey[]>;
  getConnectionRevision: () => number;
};

/**
 * Only work that started on the current connection, while the page is still mounted, may
 * publish: the API client still returns data from a replaced connection. Loads also yield to
 * a newer load. A disposed loader treats all later work as obsolete.
 */
export function createClientKeysLoader(deps: ClientKeysLoaderDeps) {
  let latestLoadId = 0;
  let disposed = false;

  const captureSession = () => {
    const revision = deps.getConnectionRevision();
    return () => !disposed && revision === deps.getConnectionRevision();
  };

  return {
    async load(): Promise<ClientKeysLoadResult> {
      if (disposed) return { status: 'obsolete' };
      const id = ++latestLoadId;
      const inSession = captureSession();
      const isCurrent = () => id === latestLoadId && inSession();
      try {
        const keys = await deps.list();
        return isCurrent() ? { status: 'loaded', keys } : { status: 'obsolete' };
      } catch (error: unknown) {
        return isCurrent() ? { status: 'failed', error } : { status: 'obsolete' };
      }
    },
    /** Runs a save; its outcome is obsolete when the page unmounted or the connection changed. */
    async mutate(operation: () => Promise<unknown>): Promise<ClientKeysMutationResult> {
      const inSession = captureSession();
      try {
        await operation();
        return inSession() ? { status: 'done' } : { status: 'obsolete' };
      } catch (error: unknown) {
        return inSession() ? { status: 'failed', error } : { status: 'obsolete' };
      }
    },
    /** Called on unmount: in-flight and later loads and saves stop publishing. */
    dispose() {
      disposed = true;
    },
  };
}

export type ClientKeysLoader = ReturnType<typeof createClientKeysLoader>;
