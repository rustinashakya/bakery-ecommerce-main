import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import KhaltiRedirect from '../../components/checkout/KhaltiRedirect';
import Button from '../../components/ui/Button';
import { PageSpinner } from '../../components/ui/Spinner';
import { khaltiApi } from '../../api/services';

const MESSAGES = {
  ORDER_ALREADY_PAID: 'Good news — this order is already paid.',
  ORDER_EXPIRED: 'The online payment window for this order has closed, so it was cancelled. You can reorder it from your orders page.',
  ORDER_NOT_PAYABLE: 'This order can no longer be paid online.',
  INVALID_PAYMENT_METHOD: 'This order isn’t set up for Khalti payment.',
  PAYMENT_METHOD_UNAVAILABLE: 'Online payment with Khalti is turned off right now. Please check your order page for other options.',
};

/** /payment/khalti/pay/:orderId — new Khalti attempt, then redirect or the "unavailable" panel. */
export default function KhaltiPay() {
  const { orderId } = useParams();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode: each initiate creates a new attempt — call once
    started.current = true;
    khaltiApi
      .initiate(orderId)
      .then((res) => setPayment(res.data.payment || { method: 'Khalti', paymentUrl: null }))
      .catch((err) => {
        // Gateway trouble keeps the order payable: show the retry / switch-to-COD panel.
        if (err.code === 'PAYMENT_GATEWAY_UNAVAILABLE') setPayment({ method: 'Khalti', paymentUrl: null, error: { code: err.code, message: err.message } });
        else setError(err);
      });
  }, [orderId]);

  if (payment) return <KhaltiRedirect payment={payment} orderId={orderId} />;
  if (!error) return <PageSpinner label="Preparing your Khalti payment" />;

  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-honey">
        <AlertTriangle className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">We couldn’t start the payment</h1>
      <p className="mt-2 text-ink-soft">{MESSAGES[error.code] || error.message}</p>
      <div className="mt-6 flex gap-3">
        <Button to={`/account/orders/${orderId}`}>View order</Button>
        <Button to="/account/orders" variant="secondary">
          All orders
        </Button>
      </div>
    </div>
  );
}
