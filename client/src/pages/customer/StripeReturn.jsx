import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, RefreshCw, XCircle } from 'lucide-react';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import SwitchToCodButton from '../../components/order/SwitchToCodButton';
import { stripeApi } from '../../api/services';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

/**
 * /payment/stripe/return?session_id=…&order=… after paying, or ?cancelled=1&order=… after backing out.
 * Query params are NOT trusted: the server asks Stripe about the session and decides.
 * Public route — verify needs only the session id.
 */
export default function StripeReturn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const sessionId = params.get('session_id');
  const orderParam = /^[a-f\d]{24}$/i.test(params.get('order') || '') ? params.get('order') : null;
  const [state, setState] = useState(() => {
    if (sessionId) return { kind: 'verifying' };
    if (params.get('cancelled')) return { kind: 'cancelled' };
    return { kind: 'error', error: { code: 'MISSING_SESSION', message: 'No payment reference was returned by Stripe.' } };
  });
  const inFlight = useRef(false);
  const started = useRef(false);

  const verify = useCallback(async () => {
    if (!sessionId || inFlight.current) return; // never two verifies at once (StrictMode / double clicks)
    inFlight.current = true;
    setState({ kind: 'verifying' });
    try {
      const res = await stripeApi.verify(sessionId);
      if (res.data?.alreadyProcessed === false) toast.success('Payment received — thank you!');
      const orderId = res.data?.order?._id || orderParam;
      navigate(orderId ? `/order-confirmation/${orderId}` : '/account/orders', { replace: true });
    } catch (error) {
      setState({ kind: 'error', error });
    } finally {
      inFlight.current = false;
    }
  }, [sessionId, orderParam, navigate, toast]);

  useEffect(() => {
    if (!sessionId || started.current) return;
    started.current = true;
    verify();
  }, [sessionId, verify]);

  if (state.kind === 'verifying') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <Spinner className="size-10 text-sage" />
        <h1 className="mt-6 text-3xl font-semibold">Confirming your card payment…</h1>
        <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted">
          <ShieldCheck className="size-4 text-sage" aria-hidden /> Checking the payment directly with Stripe
        </p>
      </div>
    );
  }

  if (state.kind === 'cancelled') {
    return (
      <Shell icon={XCircle} tone="bg-honey-light text-[#7a4f0f]" title="Payment cancelled">
        <p className="mt-2 text-ink-soft" role="alert">
          The card payment was cancelled. Nothing was charged.
          {orderParam ? ' Your order is still saved — you can try again or choose another way to pay.' : ' You can pay for your order from your orders page.'}
        </p>
        <PayAgain orderId={orderParam} canPay={!!orderParam} />
      </Shell>
    );
  }

  const { error } = state;
  if (error.code === 'PAYMENT_NOT_COMPLETE') {
    const orderId = error.field?.('orderId') || orderParam;
    const canPay = !!error.field?.('canPay');
    const expired = error.field?.('stripeStatus') === 'expired';
    return (
      <Shell icon={XCircle} tone="bg-honey-light text-[#7a4f0f]" title={expired ? 'Payment expired' : 'Payment not completed'}>
        <p className="mt-2 text-ink-soft" role="alert">
          {expired ? 'The card payment session expired before it was completed.' : 'Stripe hasn’t received a completed card payment for this order.'}
          {canPay ? ' Your order is still saved — you can try again or choose another way to pay.' : ' This order can no longer be paid online.'}
        </p>
        <PayAgain orderId={orderId} canPay={canPay} />
      </Shell>
    );
  }

  const retryable = ['PAYMENT_GATEWAY_UNAVAILABLE', 'NETWORK_ERROR', 'TIMEOUT', 'RATE_LIMITED'].includes(error.code);
  const COPY = {
    PAYMENT_GATEWAY_UNAVAILABLE: 'We couldn’t reach Stripe to confirm your payment yet. If you paid, your money is safe — please try again in a moment.',
    ORDER_EXPIRED: 'Your payment arrived after the order’s payment window closed. The order was cancelled and a refund is being processed by the bakery.',
    PAYMENT_AMOUNT_MISMATCH: 'The paid amount didn’t match your order total, so the order wasn’t marked as paid. Please contact us so we can sort it out.',
    ORDER_NOT_FOUND: 'We couldn’t find an order for this card payment.',
  };
  return (
    <Shell icon={AlertTriangle} tone="bg-honey-light text-honey" title={retryable ? 'Still confirming…' : error.code === 'ORDER_EXPIRED' ? 'Refund on the way' : 'Payment not confirmed'}>
      <p className="mt-2 text-ink-soft" role="alert">
        {COPY[error.code] || error.message}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {retryable && (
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

/** Try again / switch to COD / view order; signed-out visitors are sent to sign in first. */
function PayAgain({ orderId, canPay }) {
  const { user, status } = useAuth();
  const { settings } = useSettings();
  if (status === 'loading') return <Spinner className="mt-6 size-6 text-muted" />;
  const orderUrl = orderId ? `/account/orders/${orderId}` : '/account/orders';
  if (!user) {
    return (
      <div className="mt-6">
        <Button to={`/login?redirect=${encodeURIComponent(orderUrl)}`}>{canPay ? 'Sign in to try again' : 'Sign in to view your order'}</Button>
      </div>
    );
  }
  const offerPay = canPay && !!orderId;
  return (
    <div className="mt-6 flex flex-wrap justify-center gap-3">
      {offerPay && <Button to={`/payment/stripe/pay/${orderId}`}>Try again</Button>}
      {offerPay && settings?.codEnabled !== false && <SwitchToCodButton orderId={orderId} variant="secondary" />}
      <Button to={orderUrl} variant={offerPay ? 'ghost' : 'primary'}>
        {orderId ? 'View order' : 'View my orders'}
      </Button>
    </div>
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
