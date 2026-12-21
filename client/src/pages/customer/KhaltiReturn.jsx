import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, RefreshCw, Clock, XCircle, Banknote } from 'lucide-react';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import { khaltiApi, ordersApi } from '../../api/services';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { orderIdForPidx } from '../../utils/khalti';

/**
 * /payment/khalti/return?pidx=…&status=… — Khalti's callback.
 * Query params are NOT trusted: `status` is only a hint; the server's lookup decides.
 * Public route (works without a session cookie) — verify needs only the pidx.
 */
export default function KhaltiReturn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { settings } = useSettings();
  const pidx = params.get('pidx');
  const hint = params.get('status'); // "Completed" | "Pending" | "User canceled" — display hint only
  const [state, setState] = useState(() => (pidx ? { kind: 'verifying' } : { kind: 'error', error: { code: 'MISSING_PIDX', message: 'No payment reference was returned by Khalti.' } }));
  const [switching, setSwitching] = useState(false);
  const inFlight = useRef(false);
  const started = useRef(false);

  const verify = useCallback(async () => {
    if (!pidx || inFlight.current) return; // never two verifies at once (StrictMode / double clicks)
    inFlight.current = true;
    setState((s) => ({ ...s, kind: s.kind === 'processing' ? 'rechecking' : 'verifying' }));
    try {
      const res = await khaltiApi.verify(pidx);
      if (res.status === 202) {
        setState({ kind: 'processing', khaltiStatus: res.data?.khaltiStatus, message: res.data?.message || res.message });
        return;
      }
      // Verify returns only the order summary (§12A.3); the confirmation page loads the full order itself.
      const order = res.data?.order;
      if (res.data?.alreadyProcessed === false) toast.success('Payment received — thank you!');
      navigate(order?._id ? `/order-confirmation/${order._id}` : '/account/orders', { replace: true });
    } catch (error) {
      setState({ kind: 'error', error });
    } finally {
      inFlight.current = false;
    }
  }, [pidx, navigate, toast]);

  useEffect(() => {
    if (!pidx || started.current) return;
    started.current = true;
    verify();
  }, [pidx, verify]);

  if (state.kind === 'verifying') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <Spinner className="size-10 text-sage" />
        <h1 className="mt-6 text-3xl font-semibold">Confirming your Khalti payment…</h1>
        <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted">
          <ShieldCheck className="size-4 text-sage" aria-hidden /> Checking the transaction directly with Khalti
        </p>
        {hint && <p className="mt-2 text-xs text-muted">Khalti reported: {hint} (we’re confirming it now)</p>}
      </div>
    );
  }

  if (state.kind === 'processing' || state.kind === 'rechecking') {
    return (
      <Shell icon={Clock} tone="bg-honey-light text-[#7a4f0f]" title="Payment still processing">
        <p className="mt-2 text-ink-soft" role="status">
          {state.message || 'Khalti is still processing this payment.'} {state.khaltiStatus ? `(Khalti status: ${state.khaltiStatus})` : ''} Your order is saved — check again in a moment.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={verify} loading={state.kind === 'rechecking'}>
            <RefreshCw className="size-4" /> Check again
          </Button>
          <Button to="/account/orders" variant="secondary">
            View my orders
          </Button>
        </div>
      </Shell>
    );
  }

  const { error } = state;
  // §12A.3: the 402 carries no order id — use the one this tab remembered when it sent the user to Khalti.
  const orderId = error.field?.('orderId') || orderIdForPidx(pidx);
  const canPay = !!error.field?.('canPay');
  const khaltiStatus = error.field?.('khaltiStatus');

  const switchToCod = async () => {
    setSwitching(true);
    try {
      const res = await ordersApi.switchToCod(orderId);
      toast.success(res.message || 'Switched to Cash on Delivery');
      navigate(`/order-confirmation/${res.data?.order?._id || orderId}`, { replace: true });
    } catch (err) {
      toast.error(err);
      setSwitching(false);
    }
  };

  if (error.code === 'PAYMENT_NOT_COMPLETE') {
    const cancelled = /cancel/i.test(khaltiStatus || hint || '');
    return (
      <Shell icon={XCircle} tone="bg-honey-light text-[#7a4f0f]" title={cancelled ? 'Payment cancelled' : 'Payment expired'}>
        <p className="mt-2 text-ink-soft" role="alert">
          {cancelled ? 'The Khalti payment was cancelled.' : 'The Khalti payment session expired before it was completed.'} Nothing was charged.
          {canPay ? ' Your order is still saved — you can try again or switch to cash on delivery.' : ' The order’s payment window has closed.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {canPay && orderId && user && <Button to={`/payment/khalti/pay/${orderId}`}>Try Khalti again</Button>}
          {canPay && orderId && user && settings?.codEnabled !== false && (
            <Button variant="secondary" onClick={switchToCod} loading={switching}>
              <Banknote className="size-4" /> Switch to Cash on Delivery
            </Button>
          )}
          {canPay && orderId && !user && <Button to={`/login?redirect=${encodeURIComponent(`/account/orders/${orderId}`)}`}>Sign in to try again</Button>}
          <Button to={orderId && user ? `/account/orders/${orderId}` : '/account/orders'} variant="ghost">
            View order
          </Button>
        </div>
      </Shell>
    );
  }

  const retryable = ['PAYMENT_GATEWAY_UNAVAILABLE', 'NETWORK_ERROR', 'TIMEOUT'].includes(error.code);
  const COPY = {
    PAYMENT_GATEWAY_UNAVAILABLE: 'We couldn’t reach Khalti to confirm your payment yet. If you paid, your money is safe — please try again in a moment.',
    ORDER_EXPIRED: 'Your payment arrived after the order’s payment window closed. The order was cancelled and a refund is being processed by the bakery.',
    PAYMENT_REFUNDED: 'This Khalti payment has been refunded.',
    PAYMENT_AMOUNT_MISMATCH: 'The paid amount didn’t match your order total, so the order wasn’t marked as paid. Please contact us so we can sort it out.',
    ORDER_NOT_FOUND: 'We couldn’t find an order for this Khalti payment.',
    MISSING_PIDX: 'No payment reference was returned by Khalti.',
  };
  return (
    <Shell icon={AlertTriangle} tone="bg-honey-light text-honey" title={retryable ? 'Still confirming…' : error.code === 'ORDER_EXPIRED' ? 'Refund on the way' : 'Payment not confirmed'}>
      <p className="mt-2 text-ink-soft" role="alert">
        {COPY[error.code] || error.message}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {retryable && pidx && (
          <Button onClick={verify}>
            <RefreshCw className="size-4" /> Retry confirmation
          </Button>
        )}
        <Button to="/account/orders" variant={retryable ? 'secondary' : 'primary'}>
          View my orders
        </Button>
      </div>
    </Shell>
  );
}

function Shell({ icon: Icon, tone, title, children }) {
  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className={`flex size-16 items-center justify-center rounded-full ${tone}`}>
        <Icon className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}
