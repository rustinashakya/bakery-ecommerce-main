import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { XCircle } from 'lucide-react';
import SwitchToCodButton from '../../components/order/SwitchToCodButton';
import Button from '../../components/ui/Button';
import { PageSpinner } from '../../components/ui/Spinner';
import { esewaApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';
import { formatDateTime } from '../../utils/format';

/**
 * /payment/esewa/failure?orderId=… — contract §12.6. The endpoint needs the login cookie and order
 * ownership (axios sends cookies via withCredentials). 401 → login and come back here; 404 → friendly message.
 * Response: { orderId, orderNumber, paymentStatus, canPay, expiresAt } — "Try again" only when canPay
 * and eSewa is on; otherwise the order can be switched to Cash on Delivery.
 */
export default function EsewaFailure() {
  const [params] = useSearchParams();
  const location = useLocation();
  const { settings } = useSettings();
  const orderId = params.get('orderId');
  const valid = /^[a-f\d]{24}$/i.test(orderId || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(valid);
  const started = useRef(false);

  useEffect(() => {
    if (!valid || started.current) return;
    started.current = true;
    esewaApi
      .failure(orderId)
      .then((res) => setResult(res.data))
      .catch(setError)
      .finally(() => setLoading(false));
  }, [orderId, valid]);

  if (error?.status === 401) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (loading) return <PageSpinner label="Checking your order" />;

  const notFound = error?.status === 404 || error?.code === 'ORDER_NOT_FOUND';
  const canRetry = !!result?.canPay && !!settings?.esewaEnabled;
  const esewaOff = !!result?.canPay && !!settings && !settings.esewaEnabled;
  const canSwitchToCod = esewaOff && settings.codEnabled;
  const message = result
    ? esewaOff
      ? `No money was taken for order ${result.orderNumber}. eSewa payments are turned off right now. ${canSwitchToCod ? 'Switch to cash on delivery' : 'Please contact the bakery'} before ${formatDateTime(result.expiresAt)} to keep your order.`
      : result.canPay
      ? `No money was taken for order ${result.orderNumber}. You can try again until ${formatDateTime(result.expiresAt)}.`
      : `Order ${result.orderNumber} can no longer be paid online. You can reorder it from your orders page.`
    : notFound
      ? 'We couldn’t find this order on your account. If you were charged, please contact the bakery with your eSewa reference.'
      : error
        ? error.message
        : 'The payment was cancelled or failed on eSewa.';

  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-danger-light text-danger">
        <XCircle className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">Payment was not completed</h1>
      <p className="mt-2 text-ink-soft" role={error ? 'alert' : undefined}>
        {message}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {canSwitchToCod && <SwitchToCodButton orderId={result.orderId} />}
        {canRetry && <Button to={`/payment/esewa/pay/${result.orderId}`}>Try again</Button>}
        {valid && !notFound && (
          <Button to={`/account/orders/${orderId}`} variant={canRetry || canSwitchToCod ? 'secondary' : 'primary'}>
            View order
          </Button>
        )}
        <Button to={notFound ? '/account/orders' : '/cart'} variant="secondary">
          {notFound ? 'My orders' : 'Back to bag'}
        </Button>
      </div>
    </div>
  );
}
