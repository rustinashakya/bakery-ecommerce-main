import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import StripeRedirect from '../../components/checkout/StripeRedirect';
import SwitchToCodButton from '../../components/order/SwitchToCodButton';
import Button from '../../components/ui/Button';
import { PageSpinner } from '../../components/ui/Spinner';
import { stripeApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

const MESSAGES = {
  ORDER_ALREADY_PAID: 'Good news — this order is already paid.',
  ORDER_EXPIRED: 'The online payment window for this order has closed, so it was cancelled. You can reorder it from your orders page.',
  ORDER_NOT_PAYABLE: 'This order can no longer be paid online.',
  INVALID_PAYMENT_METHOD: 'This order isn’t set up for card payment.',
  PAYMENT_METHOD_UNAVAILABLE: 'Card payments are turned off right now. Your order is saved and nothing has been charged.',
};

/** /payment/stripe/pay/:orderId — opens the order's Stripe session (or a new one), or shows the "unavailable" panel. */
export default function StripePay() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useSettings();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode: call once
    started.current = true;
    stripeApi
      .initiate(orderId)
      .then((res) => {
        if (res.data?.alreadyPaid) {
          toast.success('This order is already paid — thank you!');
          navigate(`/order-confirmation/${orderId}`, { replace: true });
        } else setPayment(res.data?.payment || { method: 'Stripe', paymentUrl: null });
      })
      .catch((err) => {
        // Gateway trouble keeps the order payable: show the retry / switch-to-COD panel.
        if (err.code === 'PAYMENT_GATEWAY_UNAVAILABLE') setPayment({ method: 'Stripe', paymentUrl: null, error: { code: err.code, message: err.message } });
        else setError(err);
      });
  }, [orderId, navigate, toast]);

  if (payment) return <StripeRedirect payment={payment} orderId={orderId} />;
  if (!error) return <PageSpinner label="Preparing your card payment" />;

  const canSwitchToCod = error.code === 'PAYMENT_METHOD_UNAVAILABLE' && !!settings?.codEnabled;
  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-honey">
        <AlertTriangle className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">We couldn’t start the payment</h1>
      <p className="mt-2 text-ink-soft">{MESSAGES[error.code] || error.message}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {canSwitchToCod && <SwitchToCodButton orderId={orderId} />}
        <Button to={`/account/orders/${orderId}`} variant={canSwitchToCod ? 'secondary' : 'primary'}>
          View order
        </Button>
        <Button to="/account/orders" variant="secondary">
          All orders
        </Button>
      </div>
    </div>
  );
}
