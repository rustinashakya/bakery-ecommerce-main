import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import { esewaApi } from '../../api/services';

/**
 * /payment/esewa/success?data=<base64> — contract §12.5.
 * Public route: the signed payload is the proof, so it works even if the session cookie expired.
 */
export default function EsewaSuccess() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const data = params.get('data'); // URLSearchParams already URL-decodes
  const [state, setState] = useState({ status: data ? 'verifying' : 'error', error: data ? null : { code: 'PAYMENT_PAYLOAD_INVALID', message: 'No payment details were returned by eSewa.' } });
  const started = useRef(false);

  const verify = useCallback(async () => {
    setState({ status: 'verifying', error: null });
    try {
      const res = await esewaApi.verify(data);
      const order = res.data.order;
      setState({ status: 'done', error: null });
      navigate(`/order-confirmation/${order._id}`, { replace: true });
    } catch (error) {
      setState({ status: 'error', error });
    }
  }, [data, navigate]);

  useEffect(() => {
    if (!data || started.current) return;
    started.current = true;
    verify();
  }, [data, verify]);

  if (state.status !== 'error') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center" role="status" aria-live="polite">
        <Spinner className="size-10 text-sage" />
        <h1 className="mt-6 text-3xl font-semibold">Confirming your payment…</h1>
        <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted">
          <ShieldCheck className="size-4 text-sage" aria-hidden /> Verifying the eSewa signature and transaction status
        </p>
      </div>
    );
  }

  const { error } = state;
  const retryable = error.code === 'PAYMENT_GATEWAY_UNAVAILABLE' || error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT';
  const copy = {
    PAYMENT_GATEWAY_UNAVAILABLE: 'We couldn’t confirm your payment with eSewa yet. Your money is safe — please try again in a moment.',
    PAYMENT_NOT_COMPLETE: `eSewa reports this payment as ${error.details?.[0]?.message || 'not complete'}. If money was deducted, it will be reconciled automatically.`,
    ORDER_EXPIRED: 'Your payment arrived after the order’s payment window closed. The order was cancelled and a refund will be processed.',
    PAYMENT_SIGNATURE_INVALID: 'The payment response could not be verified. Please contact us if money was deducted.',
    PAYMENT_AMOUNT_MISMATCH: 'The paid amount didn’t match your order total. Please contact us so we can sort it out.',
  };

  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-honey">
        <AlertTriangle className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">{retryable ? 'Still confirming…' : 'Payment not confirmed'}</h1>
      <p className="mt-2 text-ink-soft" role="alert">
        {copy[error.code] || error.message}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {retryable && data && (
          <Button onClick={verify}>
            <RefreshCw className="size-4" /> Retry confirmation
          </Button>
        )}
        <Button to="/account/orders" variant={retryable ? 'secondary' : 'primary'}>
          View my orders
        </Button>
      </div>
    </div>
  );
}
