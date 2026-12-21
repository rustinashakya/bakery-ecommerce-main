import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, WifiOff, RefreshCw, Clock, ChevronDown } from 'lucide-react';
import Spinner from '../ui/Spinner';
import Button from '../ui/Button';
import SwitchToCodButton from '../order/SwitchToCodButton';
import useCountdown from '../../hooks/useCountdown';
import useApi from '../../hooks/useApi';
import { ordersApi, stripeApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';
import { formatDateTime } from '../../utils/format';

const FINAL_CODES = ['ORDER_EXPIRED', 'ORDER_ALREADY_PAID', 'ORDER_NOT_PAYABLE', 'PAYMENT_METHOD_UNAVAILABLE'];

/**
 * Stripe Checkout hand-off. The server created the session and returned `payment.paymentUrl`; we simply
 * navigate there. When it is null (Stripe couldn't be reached) the order is kept and we offer
 * Try again, Switch to Cash on Delivery and View order / pay later.
 */
export default function StripeRedirect({ payment: initialPayment, order, orderId: orderIdProp }) {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const [payment, setPayment] = useState(initialPayment);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState(null);
  const redirected = useRef(false);
  const orderId = order?._id || orderIdProp;
  const url = payment?.paymentUrl || null;
  // The countdown uses the ORDER's payment window; a Stripe session can stay open longer than that.
  const fetched = useApi(() => ordersApi.get(orderId), [orderId], { enabled: !order && !!orderId && !url });
  const expiresAt = order?.expiresAt || fetched.data?.order?.expiresAt || null;
  const countdown = useCountdown(expiresAt);

  useEffect(() => {
    if (!url || redirected.current) return;
    redirected.current = true; // StrictMode-safe: navigate once
    window.location.assign(url);
  }, [url]);

  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      const res = await stripeApi.initiate(orderId);
      const next = res.data?.payment;
      if (res.data?.alreadyPaid) navigate(`/order-confirmation/${orderId}`, { replace: true });
      else if (next?.paymentUrl) setPayment(next);
      else setRetryError({ code: next?.error?.code || 'PAYMENT_GATEWAY_UNAVAILABLE', message: next?.error?.message || 'Stripe did not return a payment link.' });
    } catch (err) {
      setRetryError(err);
    } finally {
      setRetrying(false);
    }
  };

  if (url) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <div className="flex size-20 items-center justify-center rounded-full bg-[#635bff]/10 text-[#635bff]">
          <Spinner className="size-9" />
        </div>
        <h1 className="mt-6 text-3xl font-semibold">Redirecting to Stripe…</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">You’ll enter your card on Stripe’s secure page, then come straight back here.</p>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-sage">
          <ShieldCheck className="size-4" aria-hidden /> Verified by our server with Stripe on return
        </p>
        <a href={url} className="mt-6 text-sm font-semibold text-terracotta-deep underline underline-offset-4">
          Not redirected? Continue to Stripe
        </a>
      </div>
    );
  }

  const failure = retryError || payment?.error || {};
  const codAllowed = settings ? settings.codEnabled : true;
  const lapsed = !!countdown?.expired;

  return (
    <div className="container-page flex max-w-xl flex-col items-center py-14 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-[#7a4f0f]">
        <WifiOff className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">Card payment isn’t available right now</h1>
      <p className="mt-3 text-ink-soft" role="alert">
        We couldn’t start the card payment. <strong className="font-semibold text-ink">Your order is saved</strong> — nothing has been charged.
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
        {!lapsed && !FINAL_CODES.includes(retryError?.code) && (
          <Button onClick={retry} variant="dark" loading={retrying}>
            {!retrying && <RefreshCw className="size-4" />} {retrying ? 'Trying again…' : 'Try card payment again'}
          </Button>
        )}
        {codAllowed && !lapsed && <SwitchToCodButton orderId={orderId} variant="secondary" />}
        <Button to={`/account/orders/${orderId}`} variant="ghost">
          View order · pay later
        </Button>
      </div>
      {retryError && !retrying && (
        <p role="status" className="mt-3 text-sm text-danger">
          {retryError.message}
        </p>
      )}

      <details className="group mt-8 w-full rounded-xl border border-line bg-white px-4 py-3 text-left text-xs text-muted">
        <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-ink-soft">
          Technical details
          <ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden />
        </summary>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          <dt>Gateway</dt>
          <dd>Stripe Checkout</dd>
          <dt>Error code</dt>
          <dd className="font-mono">{failure.code || '—'}</dd>
          <dt>Message</dt>
          <dd className="break-words">{failure.message || '—'}</dd>
        </dl>
      </details>
    </div>
  );
}
