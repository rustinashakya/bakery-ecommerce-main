import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, WifiOff, RefreshCw, Banknote, Clock, ChevronDown } from 'lucide-react';
import Spinner from '../ui/Spinner';
import Button from '../ui/Button';
import useCountdown from '../../hooks/useCountdown';
import useApi from '../../hooks/useApi';
import { rememberKhaltiAttempt } from '../../utils/khalti';
import { khaltiApi, ordersApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../utils/format';

/**
 * Khalti KPG-2 hand-off. The server already initiated the payment and returned
 * `payment.paymentUrl`; we simply navigate there (no form, nothing signed client-side).
 * When `paymentUrl` is null (initiate failed server-side) the order is kept and we offer:
 * Retry (POST /payments/khalti/initiate), Switch to Cash on Delivery, View order / pay later (countdown),
 * and a collapsed technical-details block.
 */
export default function KhaltiRedirect({ payment: initialPayment, order, orderId: orderIdProp }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useSettings();
  const [payment, setPayment] = useState(initialPayment);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const redirected = useRef(false);
  const orderId = order?._id || orderIdProp;
  const url = payment?.paymentUrl || null;
  // Pay-later countdown uses the ORDER's window (order.expiresAt), never khalti.expiresAt — a pidx can
  // expire sooner, and "Try again" simply creates a new one. Fetch the order when we only have its id.
  const fetched = useApi(() => ordersApi.get(orderId), [orderId], { enabled: !order && !!orderId && !url });
  const expiresAt = order?.expiresAt || fetched.data?.order?.expiresAt || null;
  const countdown = useCountdown(expiresAt);

  useEffect(() => {
    if (!url || redirected.current) return;
    redirected.current = true; // StrictMode-safe: navigate once
    rememberKhaltiAttempt(payment?.pidx, orderId); // lets the return page offer Try again / Switch to COD
    window.location.assign(url);
  }, [url, payment?.pidx, orderId]);

  const retry = async () => {
    if (!orderId) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const res = await khaltiApi.initiate(orderId);
      const next = res.data?.payment || null;
      if (next?.paymentUrl) setPayment(next);
      else setRetryError({ code: next?.error?.code || 'PAYMENT_GATEWAY_UNAVAILABLE', message: next?.error?.message || 'Khalti did not return a payment link.' });
    } catch (err) {
      setRetryError(err);
    } finally {
      setRetrying(false);
    }
  };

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

  if (url) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <div className="flex size-20 items-center justify-center rounded-full bg-[#5c2d91]/10 text-[#5c2d91]">
          <Spinner className="size-9" />
        </div>
        <h1 className="mt-6 text-3xl font-semibold">Redirecting to Khalti…</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">You’ll complete the payment on Khalti’s secure page, then come straight back here.</p>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-sage">
          <ShieldCheck className="size-4" aria-hidden /> Verified by our server with Khalti on return
        </p>
        <a href={url} className="mt-6 text-sm font-semibold text-terracotta-deep underline underline-offset-4">
          Not redirected? Continue to Khalti
        </a>
      </div>
    );
  }

  const failure = retryError || payment?.error || {};
  const codAllowed = settings ? settings.codEnabled : true;
  const lapsed = !!countdown?.expired;
  const busyRetry = retryError && (retryError.code === 'ORDER_EXPIRED' || retryError.code === 'ORDER_ALREADY_PAID' || retryError.code === 'ORDER_NOT_PAYABLE');

  return (
    <div className="container-page flex max-w-xl flex-col items-center py-14 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-[#7a4f0f]">
        <WifiOff className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">Khalti isn’t available right now</h1>
      <p className="mt-3 text-ink-soft" role="alert">
        We couldn’t start the Khalti payment. <strong className="font-semibold text-ink">Your order is saved</strong> — nothing has been charged.
      </p>

      {countdown && (
        <p className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${lapsed ? 'bg-danger-light text-danger' : 'bg-cream-dark text-ink-soft'}`}>
          <Clock className="size-4" aria-hidden />
          {lapsed ? (
            'The online payment window has closed.'
          ) : (
            <span>
              Pay within <strong className="tabular-nums text-ink">{countdown.text}</strong> (until {formatDateTime(expiresAt)})
            </span>
          )}
        </p>
      )}

      <div className="mt-7 flex w-full flex-col gap-2.5 sm:w-auto">
        {!lapsed && !busyRetry && (
          <Button onClick={retry} variant="dark" loading={retrying}>
            {!retrying && <RefreshCw className="size-4" />} {retrying ? 'Trying again…' : 'Try Khalti again'}
          </Button>
        )}
        {codAllowed && orderId && !lapsed && (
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
      {retryError && !retrying && (
        <p role="status" className="mt-3 text-sm text-danger">
          {retryError.message}
        </p>
      )}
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
          <dt>Gateway</dt>
          <dd>Khalti (KPG-2 Web Checkout)</dd>
          <dt>Error code</dt>
          <dd className="font-mono">{failure.code || '—'}</dd>
          <dt>Message</dt>
          <dd className="break-words">{failure.message || '—'}</dd>
          {payment?.pidx && (
            <>
              <dt>pidx</dt>
              <dd className="break-all font-mono">{payment.pidx}</dd>
            </>
          )}
        </dl>
      </details>
    </div>
  );
}
