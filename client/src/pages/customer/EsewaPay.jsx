import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import EsewaRedirectForm from '../../components/checkout/EsewaRedirectForm';
import SwitchToCodButton from '../../components/order/SwitchToCodButton';
import Button from '../../components/ui/Button';
import { PageSpinner } from '../../components/ui/Spinner';
import { esewaApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';

/** /payment/esewa/pay/:orderId — contract §12.4 retry: new transaction_uuid, then gateway probe + auto-submit (SPEC §17.7). */
export default function EsewaPay() {
  const { orderId } = useParams();
  const { settings } = useSettings();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode: each initiate creates a new attempt — call once
    started.current = true;
    esewaApi
      .initiate(orderId)
      .then((res) => setPayment(res.data.payment))
      .catch(setError);
  }, [orderId]);

  if (payment) return <EsewaRedirectForm payment={payment} orderId={orderId} />;
  if (!error) return <PageSpinner label="Preparing your eSewa payment" />;

  const canSwitchToCod = error.code === 'PAYMENT_METHOD_UNAVAILABLE' && !!settings?.codEnabled;
  const messages = {
    ORDER_ALREADY_PAID: 'Good news — this order is already paid.',
    ORDER_EXPIRED: 'The online payment window for this order has closed, so it was cancelled. You can reorder it from your orders page.',
    PAYMENT_METHOD_UNAVAILABLE: 'Online payment with eSewa is turned off right now. Your order is saved and nothing has been charged.',
    ORDER_NOT_PAYABLE: 'This order can no longer be paid online.',
  };
  return (
    <div className="container-page flex max-w-lg flex-col items-center py-20 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-honey-light text-honey">
        <AlertTriangle className="size-8" aria-hidden />
      </div>
      <h1 className="mt-5 text-3xl font-semibold">We couldn’t start the payment</h1>
      <p className="mt-2 text-ink-soft">{messages[error.code] || error.message}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {canSwitchToCod && <SwitchToCodButton orderId={orderId} />}
        <Button to={`/account/orders/${orderId}`} variant={canSwitchToCod ? 'secondary' : 'primary'}>View order</Button>
        <Button to="/account/orders" variant="secondary">
          All orders
        </Button>
      </div>
    </div>
  );
}
