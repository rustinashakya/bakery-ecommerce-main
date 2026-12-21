import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, PackageSearch, XCircle } from 'lucide-react';
import Button from '../../components/ui/Button';
import { PaymentStatusBadge } from '../../components/ui/Badge';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBlock } from '../../components/ui/Skeleton';
import SwitchToCodButton from '../../components/order/SwitchToCodButton';
import OrderItems from '../../components/order/OrderItems';
import OrderPricing from '../../components/order/OrderPricing';
import FulfillmentSummary from '../../components/order/FulfillmentSummary';
import useApi from '../../hooks/useApi';
import { ordersApi } from '../../api/services';
import { useSettings } from '../../context/SettingsContext';

export default function OrderConfirmation() {
  const { orderId } = useParams();
  const { settings } = useSettings();
  const { data, loading, error, reload } = useApi(() => ordersApi.get(orderId), [orderId], { refetchOnFocus: true });

  if (loading) {
    return (
      <div className="container-page max-w-3xl py-16">
        <LoadingBlock lines={8} />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} className="container-page" />;

  const order = data.order;
  const cancelled = order.status === 'Cancelled';
  const online = order.paymentMethod === 'eSewa' || order.paymentMethod === 'Khalti';
  const esewaOff = order.paymentMethod === 'eSewa' && !!settings && !settings.esewaEnabled;
  const canPayOnline = order.canPay && (order.paymentMethod !== 'eSewa' || !!settings?.esewaEnabled);
  const canSwitchToCod = order.canPay && esewaOff && settings.codEnabled;
  const awaitingPayment = !cancelled && online && !order.isPaid && order.canPay;
  const paymentLapsed = !cancelled && online && !order.isPaid && !order.canPay;
  const state = cancelled ? 'cancelled' : awaitingPayment ? 'awaiting' : paymentLapsed ? 'lapsed' : 'placed';
  const COPY = {
    placed: ['Thank you! Your order is in.', 'We’ll start baking as soon as the bakery confirms.', CheckCircle2, 'bg-sage-light text-sage'],
    awaiting: ['Awaiting payment', esewaOff ? `eSewa payments are turned off right now. ${canSwitchToCod ? 'Switch to cash on delivery' : 'Please contact the bakery'} before the payment window closes to secure your slot.` : `We haven’t received your ${order.paymentMethod} payment yet. Complete it before the online payment window closes to secure your slot.`, Clock, 'bg-honey-light text-honey'],
    lapsed: ['Payment window closed', `We didn’t receive your ${order.paymentMethod} payment in time. If money was deducted, check the order page — it will be reconciled.`, AlertTriangle, 'bg-honey-light text-honey'],
    cancelled: ['This order was cancelled', order.cancelReason ? `Reason: ${order.cancelReason}. You can reorder it from your orders page.` : 'You can reorder it from your orders page.', XCircle, 'bg-danger-light text-danger'],
  };
  const [headline, body, HeroIcon, tone] = COPY[state];

  return (
    <div className="container-page max-w-3xl py-12">
      <div className="text-center">
        <div className={`mx-auto flex size-20 items-center justify-center rounded-full ${tone}`}>
          <HeroIcon className="size-10" aria-hidden />
        </div>
        <p className="eyebrow mt-6">Order {order.orderNumber}</p>
        <h1 className="mt-2 text-4xl font-semibold sm:text-5xl">{headline}</h1>
        <p className="mx-auto mt-3 max-w-lg text-ink-soft">{body}</p>
        {state === 'placed' && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted">
            <PackageSearch className="size-4 shrink-0" aria-hidden />
            <span>
              Follow every step in your{' '}
              <Link to="/account/orders" className="font-semibold text-terracotta-deep hover:underline">
                order history
              </Link>
              .
            </span>
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {canSwitchToCod && <SwitchToCodButton orderId={order._id} onError={reload} />}
          {canPayOnline && <Button to={order.paymentMethod === 'Khalti' ? `/payment/khalti/pay/${order._id}` : `/payment/esewa/pay/${order._id}`}>Pay with {order.paymentMethod}</Button>}
          <Button to={`/account/orders/${order._id}`} variant={canPayOnline || canSwitchToCod ? 'secondary' : 'primary'}>
            Track order
          </Button>
          <Button to="/shop" variant="secondary">
            Keep shopping
          </Button>
        </div>
      </div>

      <div className="card mt-10 divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-xl font-semibold">Summary</h2>
          <PaymentStatusBadge status={order.paymentStatus} method={order.paymentMethod} />
        </div>
        <div className="p-5">
          <FulfillmentSummary order={order} />
        </div>
        <div className="px-5">
          <OrderItems items={order.items} />
        </div>
        <div className="p-5">
          <OrderPricing order={order} />
        </div>
      </div>
    </div>
  );
}
