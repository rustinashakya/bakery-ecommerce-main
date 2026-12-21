import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { settingsApi } from '../api/services';
import { setGuestCartLimits } from '../utils/guestCart';

/**
 * Store settings (contract §3A.1). The single client-side source for business rules and storefront copy.
 * There are deliberately NO numeric fallbacks: consumers render a skeleton while `loading`, and hide
 * (or show an error with Retry) when `error` is set and nothing has loaded yet (SPEC §17.2).
 */
const SettingsContext = createContext(null);

const FOCUS_REFETCH_MS = 60 * 1000;

export function SettingsProvider({ children }) {
  const [state, setState] = useState({ settings: null, limits: null, timeZone: null, error: null, loading: true });
  const lastFetch = useRef(0);
  const inFlight = useRef(null);

  const apply = useCallback((data) => {
    if (!data?.settings) return;
    setGuestCartLimits(data.limits);
    setState({ settings: data.settings, limits: data.limits || null, timeZone: data.timeZone || null, error: null, loading: false });
  }, []);

  const load = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    lastFetch.current = Date.now();
    inFlight.current = settingsApi
      .get()
      .then((res) => {
        apply(res.data);
        return res.data;
      })
      .catch((error) => {
        // Keep the last good settings if a background refetch fails; only surface the error on first load.
        setState((s) => (s.settings ? s : { ...s, error, loading: false }));
        return null;
      })
      .finally(() => {
        inFlight.current = null;
      });
    return inFlight.current;
  }, [apply]);

  const reload = useCallback(() => {
    setState((s) => (s.settings ? s : { ...s, error: null, loading: true }));
    return load();
  }, [load]);

  useEffect(() => {
    load();
  }, [load]);

  // Refetch when the tab regains focus, at most once a minute (so admin edits reach open storefronts).
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastFetch.current >= FOCUS_REFETCH_MS) load();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const value = useMemo(
    () => ({
      settings: state.settings,
      limits: state.limits,
      timeZone: state.timeZone,
      loading: state.loading && !state.settings,
      error: state.settings ? null : state.error,
      ready: !!state.settings,
      reload,
      /** Called by the admin Store Settings page after a successful PUT (then a fresh public read). */
      afterAdminSave: () => {
        lastFetch.current = 0;
        return load();
      },
    }),
    [state, reload, load],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
