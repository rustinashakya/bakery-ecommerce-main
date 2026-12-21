import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Tiny data-fetching hook. `fetcher` returns a promise of the API envelope.
 * Re-runs whenever `deps` change; exposes { data, meta, error, loading, reload, setData }.
 * `refetchOnFocus`: silently re-fetch (no loading flash) when the tab regains focus, at most every 30 s,
 * so customer views pick up admin edits (order status, stock, settings) without a manual reload.
 */
const FOCUS_THROTTLE_MS = 30 * 1000;

export default function useApi(fetcher, deps = [], { enabled = true, refetchOnFocus = false } = {}) {
  const [state, setState] = useState({ data: null, meta: null, error: null, loading: enabled });
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  const lastFetch = useRef(0);
  useLayoutEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    if (!enabled) {
      setState((s) => ({ ...s, loading: false }));
      return undefined;
    }
    let cancelled = false;
    lastFetch.current = Date.now();
    setState((s) => ({ ...s, loading: true, error: null }));
    fetcherRef
      .current()
      .then((res) => {
        if (!cancelled) setState({ data: res?.data ?? null, meta: res?.meta ?? null, error: null, loading: false });
      })
      .catch((error) => {
        if (!cancelled) setState((s) => ({ ...s, error, loading: false }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, enabled]);

  useEffect(() => {
    if (!enabled || !refetchOnFocus) return undefined;
    let cancelled = false;
    const onFocus = () => {
      if (document.visibilityState === 'hidden' || Date.now() - lastFetch.current < FOCUS_THROTTLE_MS) return;
      lastFetch.current = Date.now();
      fetcherRef
        .current()
        .then((res) => {
          if (!cancelled) setState((s) => (s.loading ? s : { data: res?.data ?? null, meta: res?.meta ?? null, error: null, loading: false }));
        })
        .catch(() => {
          /* keep showing the last good data on a background failure */
        });
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, refetchOnFocus]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((updater) => {
    setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater }));
  }, []);

  return { ...state, reload, setData };
}
