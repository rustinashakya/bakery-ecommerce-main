import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, WifiOff, RefreshCw, Banknote, Clock, ChevronDown, HelpCircle } from 'lucide-react';
import Spinner from '../ui/Spinner';
import useCountdown from '../../hooks/useCountdown';
import Button from '../ui/Button';
import { esewaApi, ordersApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, formatNPR } from '../../utils/format';

const FALLBACK_GATEWAY = import.meta.env.VITE_ESEWA_GATEWAY_URL;

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

/** "just now" / "12s ago" / "3 min ago" relative to `now`. */
function relativeTime(iso, now) {
  const secs = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(secs) || secs < 5) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  return `${Math.round(secs / 60)} min ago`;
}

/**
 * Contract §12.3 + SPEC §17.7. Probes `GET /payments/esewa/gateway-status` first:
 * - reachable → auto-submit the hidden POST form (exactly the server-signed fields, once);
 * - unreachable → friendly panel: Retry check, Switch to Cash on Delivery, Pay later (countdown), technical details;
 * - probe failed (our API) → same panel plus "Continue to eSewa anyway".
 * The client never computes or alters amounts/signatures, and never fakes a payment.
 */
export default function EsewaRedirectForm({ payment, order, orderId: orderIdProp }) {
  const formRef = useRef(null);
  const submitted = useRef(false);
  const probing = useRef(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useSettings();
  const action = payment?.gatewayUrl || FALLBACK_GATEWAY;
  const orderId = order?._id || orderIdProp;
  const expiresAt = payment?.expiresAt || order?.expiresAt || null;
  const countdown = useCountdown(expiresAt);

  const [phase, setPhase] = useState('checking'); // checking | redirecting | unreachable | unknown
  const [status, setStatus] = useState(null);
  const [probeError, setProbeError] = useState(null);
  const [retrying, setRetrying] = useState(false); // in-panel retry (keeps the panel visible)
  const [lastRetryAt, setLastRetryAt] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');

  const submit = useCallback(() => {
    if (submitted.current) return;
    submitted.current = true; // StrictMode-safe: never post twice
    setPhase('redirecting');
    formRef.current?.submit();
  }, []);

  const probe = useCallback(
    async (refresh = false) => {
      if (probing.current) return;
      probing.current = true;
      // First probe shows the full "Connecting…" screen; retries keep the panel and spin the button.
      const inPanel = refresh;
      if (inPanel) {
        setRetrying(true);
        setLastRetryAt(Date.now());
      } else setPhase('checking');
      try {
        const res = await esewaApi.gatewayStatus(refresh);
        const data = res.data || {};
        setStatus(data);
        setProbeError(null);
        if (data.reachable === true) submit();
        else setPhase('unreachable');
      } catch (err) {
        setStatus(null);
        setProbeError(err);
        setPhase('unknown');
      } finally {
        probing.current = false;
        setRetrying(false);
      }
    },
    [submit],
  );

  useEffect(() => {
    if (!payment || !action) return;
    probe(false);
  }, [payment, action, probe]);

  // Server allows a forced re-probe at most every 10 s (contract §12.9) — mirror that as a button cooldown.
  const RETRY_COOLDOWN_MS = 10 * 1000;
  const cooldownLeft = lastRetryAt ? Math.max(0, Math.ceil((lastRetryAt + RETRY_COOLDOWN_MS - tick) / 1000)) : 0;
  useEffect(() => {
    if (!lastRetryAt && !status?.checkedAt) return undefined;
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lastRetryAt, status?.checkedAt]);

  const switchToCod = async () => {
    if (!orderId) return;
    setSwitching(true);
    setSwitchError('');
    try {
      const res = await ordersApi.switchToCod(orderId);
      toast.success(res.message || 'Switched to Cash on Delivery');
      navigate(`/order-confirmation/${res.data?.order?._id || orderId}`, { replace: true });
    } catch (err) {
      setSwitchError(err.message);
      setSwitching(false);
    }
  };

  if (!payment) return null;
  const fields = payment.fields || {};
  const host = status?.host || hostOf(action);
  const codAllowed = settings ? settings.codEnabled : true;

  const hiddenForm = (
    <form ref={formRef} method="POST" action={action} className="hidden" aria-hidden>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
    </form>
  );

  if (phase === 'checking' || phase === 'redirecting') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <div className="flex size-20 items-center justify-center rounded-full bg-[#60bb46]/15 text-[#3f8a2c]">
          <Spinner className="size-9" />
        </div>
        <h1 className="mt-6 text-3xl font-semibold">{phase === 'checking' ? 'Connecting to eSewa…' : 'Redirecting to eSewa…'}</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">
          You’ll pay <strong className="text-ink">{formatNPR(Number(fields.total_amount))}</strong> securely on eSewa. Please don’t close this tab.
        </p>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-sage">
          <ShieldCheck className="size-4" aria-hidden /> Signed by our server · verified on return
        </p>
        {hiddenForm}
      </div>
    );
  }

  const unknown = phase === 'unknown';
  return (
    <div className="container-page flex max-w-xl flex-col items-center py-14 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-[#7a4f0f]">
        {unknown ? <HelpCircle className="size-8" aria-hidden /> : <WifiOff className="size-8" aria-hidden />}
      </div>
      <h1 className="mt-5 text-3xl font-semibold">{unknown ? 'We couldn’t check eSewa right now' : 'eSewa isn’t reachable right now'}</h1>
      <p className="mt-3 text-ink-soft" role="alert">
        {unknown ? (
          <>We couldn’t confirm whether eSewa’s gateway ({host}) is reachable. </>
        ) : (
          <>
            eSewa’s test gateway (<strong className="font-semibold text-ink">{host}</strong>) isn’t reachable from your network right now.{' '}
          </>
        )}
        <strong className="font-semibold text-ink">Your order is saved</strong> — nothing has been charged.
      </p>

      {countdown && (
        <p className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${countdown.expired ? 'bg-danger-light text-danger' : 'bg-cream-dark text-ink-soft'}`}>
          <Clock className="size-4" aria-hidden />
          {countdown.expired ? (
            'The online payment window has closed.'
          ) : (
            <span>
              Pay within <strong className="tabular-nums text-ink">{countdown.text}</strong> (until {formatDateTime(expiresAt)})
            </span>
          )}
        </p>
      )}

      <div className="mt-7 flex w-full flex-col gap-2.5 sm:w-auto">
        <Button onClick={() => probe(true)} variant="dark" loading={retrying} disabled={retrying || cooldownLeft > 0}>
          {!retrying && <RefreshCw className="size-4" />}
          {retrying ? 'Checking…' : cooldownLeft > 0 ? `Retry check (${cooldownLeft}s)` : 'Retry check'}
        </Button>
        {!retrying && (status?.checkedAt || probeError) && (
          <p className="text-xs text-muted" role="status" aria-live="polite">
            {status?.checkedAt ? `Checked ${relativeTime(status.checkedAt, tick)}` : 'Check failed'} ·{' '}
            {unknown ? 'gateway status unknown' : 'still unreachable'}
            {status?.cached ? ' (cached result)' : ''}
          </p>
        )}
        {unknown && (
          <Button onClick={submit} variant="secondary">
            Continue to eSewa anyway
          </Button>
        )}
        {codAllowed && orderId && !countdown?.expired && (
          <Button onClick={switchToCod} loading={switching} variant="secondary">
            <Banknote className="size-4" /> Switch this order to Cash on Delivery
          </Button>
        )}
        {orderId && (
          <Button to={`/account/orders/${orderId}`} variant="ghost">
            View order · pay later
          </Button>
        )}
      </div>
      {switchError && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {switchError}
        </p>
      )}

      <details className="group mt-8 w-full rounded-xl border border-line bg-white px-4 py-3 text-left text-xs text-muted">
        <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-ink-soft">
          Technical details
          <ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden />
        </summary>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          <dt>Gateway host</dt>
          <dd className="break-all font-mono">{host || '—'}</dd>
          <dt>Checked at</dt>
          <dd>{status?.checkedAt ? formatDateTime(status.checkedAt) : '—'}</dd>
          <dt>Result</dt>
          <dd className="break-words">{status?.message || probeError?.message || '—'}</dd>
          {status?.cached !== undefined && (
            <>
              <dt>Cached</dt>
              <dd>{status.cached ? 'yes' : 'no'}</dd>
            </>
          )}
        </dl>
      </details>
      {hiddenForm}
    </div>
  );
}
