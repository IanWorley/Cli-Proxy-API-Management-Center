import type { ClientApiKey } from '@/types/config';

export type ClientKeysLoadResult =
  | { status: 'loaded'; keys: ClientApiKey[] }
  | { status: 'failed'; error: unknown }
  | { status: 'obsolete' };

export type ClientKeysLoaderDeps = {
  list: () => Promise<ClientApiKey[]>;
  getConnectionRevision: () => number;
};

/**
 * Only the newest load, still on the connection it started on, may publish. The API client
 * suppresses stale response events but still returns data, so callers must not trust it blindly.
 */
export function createClientKeysLoader(deps: ClientKeysLoaderDeps) {
  let latestId = 0;
  return {
    async load(): Promise<ClientKeysLoadResult> {
      const id = ++latestId;
      const revision = deps.getConnectionRevision();
      const isCurrent = () => id === latestId && revision === deps.getConnectionRevision();
      try {
        const keys = await deps.list();
        return isCurrent() ? { status: 'loaded', keys } : { status: 'obsolete' };
      } catch (error: unknown) {
        return isCurrent() ? { status: 'failed', error } : { status: 'obsolete' };
      }
    },
    /** Retires in-flight loads (on unmount); later loads still publish. */
    dispose() {
      latestId += 1;
    },
  };
}
