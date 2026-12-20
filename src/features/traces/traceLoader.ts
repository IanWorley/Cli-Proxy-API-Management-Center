export type TraceLoadResult<T> =
  { status: 'loaded'; value: T } | { status: 'failed'; error: unknown } | { status: 'obsolete' };

export type TraceLoaderDeps = {
  getConnectionRevision: () => number;
};

export type TraceLoader = ReturnType<typeof createTraceLoader>;

/**
 * One loader serves one listing (a tab with one set of filters) on the connection it was created
 * on. The API client still returns data from a replaced connection, so a response that arrives
 * after a connection change, or after the listing was disposed, must not publish.
 */
export function createTraceLoader(deps: TraceLoaderDeps) {
  const revision = deps.getConnectionRevision();
  let disposed = false;
  const isCurrent = () => !disposed && revision === deps.getConnectionRevision();

  return {
    async load<T>(request: () => Promise<T>): Promise<TraceLoadResult<T>> {
      if (!isCurrent()) return { status: 'obsolete' };
      try {
        const value = await request();
        return isCurrent() ? { status: 'loaded', value } : { status: 'obsolete' };
      } catch (error: unknown) {
        return isCurrent() ? { status: 'failed', error } : { status: 'obsolete' };
      }
    },
    /** Called when the listing is replaced or unmounted: in-flight and later loads stop publishing. */
    dispose() {
      disposed = true;
    },
  };
}
