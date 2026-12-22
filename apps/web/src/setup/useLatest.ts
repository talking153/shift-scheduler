import { useCallback, useEffect, useRef } from 'react';

/**
 * For loads that can overlap (StrictMode, a quick change of week, Retry). Each call supersedes the one before: it aborts the older
 * request and returns the signal of the new one. After every `await`, an aborted load must stop without touching state.
 * Leaving the screen aborts too.
 */
export function useLatest(): () => AbortSignal {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  return useCallback(() => {
    current.current?.abort();
    current.current = new AbortController();
    return current.current.signal;
  }, []);
}
