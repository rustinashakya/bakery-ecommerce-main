import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer, RotateCcw, Wallet, XCircle, RefreshCw, AlertTriangle, PackageSearch } from 'lucide-react';
import Button from '../../../components/ui/Button';
import { OrderStatusBadge, PaymentStatusBadge } from '../../../components/ui/Badge';
import ErrorState from '../../../components/ui/ErrorState';
import EmptyState from '../../../components/ui/EmptyState';
import { LoadingBlock } from '../../../components/ui/Skeleton';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import StatusTimeline from '../../../components/order/StatusTimeline';
import SwitchToCodButton from '../../../components/order/SwitchToCodButton';
import OrderItems from '../../../components/order/OrderItems';
import OrderPricing from '../../../components/order/OrderPricing';
import FulfillmentSummary from '../../../components/order/FulfillmentSummary';
import useApi from '../../../hooks/useApi';
import { esewaApi, khaltiApi, ordersApi, stripeApi } from '../../../api/services';
import { useCart } from '../../../context/CartContext';
import { describeSkip } from '../../../utils/cart';
import { useSettings } from '../../../context/SettingsContext';
import { useToast } from '../../../context/ToastContext';
import { orderPayment, payActionLabel, paymentName } from '../../../utils/payment';
import { formatDateTime } from '../../../utils/format';

export default function OrderDetail() {
  const { orderId } = useParams();
  const toast = useToast();
  const { setServerCart, openDrawer } = useCart();
  const { settings } = useSettings();
  const { data, loading, error, reload, setData } = useApi(() => ordersApi.get(orderId), [orderId], { refetchOnFocus: true });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');

  if (loading) return <LoadingBlock lines={10} />;
  if (error?.status === 404) {
    return <EmptyState icon={PackageSearch} title="Order not found" description="We couldn’t find this order on your account." action={<Button to="/account/orders">Back to orders</Button>} />;
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const order = data.order;

  const cancel = async () => {
    setBusy('cancel');
    try {
      const res = await ordersApi.cancel(order._id, reason.trim());
      setData({ order: res.data.order });
      setCancelOpen(false);
      toast.success(res.message || 'Order cancelled');
    } catch (err) {
      toast.error(err);
      if (err.code === 'ORDER_NOT_CANCELLABLE') reload();
    } finally {
      setBusy('');
    }
  };

  const reorder = async () => {
    setBusy('reorder');
    try {
      const res = await ordersApi.reorder(order._id);
      setServerCart(res.data.cart);
      res.data.skipped?.forEach((s) => toast.warning(describeSkip(s)));
      toast.success(res.message);
      openDrawer();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy('');
    }
  };

  const checkPayment = async () => {
    setBusy('status');
    if (order.paymentMethod === 'Khalti') {
      try {
        const res = await khaltiApi.verify(order.khalti.pidx);
        if (res.status === 202) toast.info(`Khalti is still processing this payment${res.data?.khaltiStatus ? ` (${res.data.khaltiStatus})` : ''}.`);
        else {
          toast.success('Payment confirmed — thank you!');
          reload();
        }
      } catch (err) {
        toast.error(err.code === 'PAYMENT_NOT_COMPLETE' ? `Khalti reports this payment as ${String(err.field('khaltiStatus') || 'not completed').toLowerCase()}.` : err);
        if (['ORDER_EXPIRED', 'PAYMENT_NOT_COMPLETE'].includes(err.code)) reload();
      } finally {
        setBusy('');
      }
      return;
    }
    if (order.paymentMethod === 'Stripe') {
      try {
        await stripeApi.verify(order.stripe.sessionId);
        toast.success('Payment confirmed — thank you!');
        reload();
      } catch (err) {
        if (err.code !== 'PAYMENT_NOT_COMPLETE') toast.error(err);
        else toast.info(err.field('stripeStatus') === 'expired' ? 'The card payment session expired without a payment.' : 'This card payment hasn’t been completed yet.');
        if (['ORDER_EXPIRED', 'PAYMENT_NOT_COMPLETE'].includes(err.code)) reload();
      } finally {
        setBusy('');
      }
      return;
    }
    try {
      const res = await esewaApi.status(order._id);
      if (res.data.esewaStatus === 'COMPLETE') {
        toast.success('Payment confirmed — thank you!');
        reload();
      } else {
        toast.info(`eSewa reports this payment as ${res.data.esewaStatus.replace('_', ' ').toLowerCase()}.`);
      }
    } catch (err) {
      toast.error(err);
      if (err.code === 'ORDER_EXPIRED') reload();
    } finally {
      setBusy('');
    }
  };

  const { online, methodOff, offMessage, payPath, canPayOnline, canSwitchToCod } = orderPayment(order, settings);
  const unpaidOnline = online && !order.isPaid && order.status === 'Pending';
  const canCheckStatus =
    order.paymentMethod === 'eSewa' || (order.paymentMethod === 'Khalti' && !!order.khalti?.pidx) || (order.paymentMethod === 'Stripe' && !!order.stripe?.sessionId);

  return (
    <div className="space-y-6">
      <Link to="/account/orders" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> All orders
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-semibold">Order {order.orderNumber}</h2>
          <p className="mt-1 text-sm text-muted">Placed {formatDateTime(order.createdAt)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <OrderStatusBadge status={order.status} fulfillmentType={order.fulfillment?.type} />
            <PaymentStatusBadge status={order.paymentStatus} method={order.paymentMethod} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPayOnline && (
            <Button to={payPath} variant="sage">
              <Wallet className="size-4" /> {payActionLabel(order.paymentMethod)}
            </Button>
          )}
          {canSwitchToCod && <SwitchToCodButton orderId={order._id} onError={reload} variant="sage" />}
          <Button variant="secondary" onClick={reorder} loading={busy === 'reorder'}>
            <RotateCcw className="size-4" /> Order again
          </Button>
          <Button variant="secondary" to={`/account/orders/${order._id}/invoice`}>
            <Printer className="size-4" /> Invoice
          </Button>
          {order.canCancel && (
            <Button variant="danger-ghost" onClick={() => setCancelOpen(true)}>
              <XCircle className="size-4" /> Cancel
            </Button>
          )}
        </div>
      </div>

      {unpaidOnline && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-honey/30 bg-honey-light p-4 text-sm text-[#7a4f0f]">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {order.canPay && methodOff
              ? `${offMessage} ${canSwitchToCod ? 'Switch to cash on delivery' : 'Please contact the bakery'} before ${formatDateTime(order.expiresAt)} or the order will be cancelled automatically.`
              : order.canPay
              ? `Awaiting ${paymentName(order.paymentMethod)} payment. Pay before ${formatDateTime(order.expiresAt)} or the order will be cancelled automatically.`
              : 'The payment window has closed.'}
          </p>
          {canCheckStatus && (
            <Button size="sm" variant="secondary" onClick={checkPayment} loading={busy === 'status'}>
              <RefreshCw className="size-4" /> Already paid? Check status
            </Button>
          )}
        </div>
      )}
      {order.paymentStatus === 'Refund Due' && (
        <p className="rounded-2xl border border-danger/20 bg-danger-light p-4 text-sm text-danger">A refund of your payment is being processed by the bakery.</p>
      )}

      <section className="card p-5 sm:p-6" aria-label="Order status">
        <StatusTimeline order={order} />
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card px-5 sm:px-6" aria-label="Items">
          <OrderItems items={order.items} />
        </section>
        <div className="space-y-6">
          <section className="card p-5" aria-label="Fulfilment">
            <FulfillmentSummary order={order} />
            {order.notes && <p className="mt-3 rounded-xl bg-cream px-3 py-2 text-sm text-ink-soft">“{order.notes}”</p>}
          </section>
          <section className="card p-5" aria-label="Payment summary">
            <OrderPricing order={order} />
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={cancel}
        loading={busy === 'cancel'}
        title="Cancel this order?"
        description={order.isPaid ? `Your ${order.paymentMethod === 'COD' ? '' : `${paymentName(order.paymentMethod)} `}payment will be marked for refund.` : 'We’ll release your slot and stop preparing this order.'}
        confirmLabel="Cancel order"
      >
        <label htmlFor="cancel-reason" className="label mt-4">
          Reason (optional)
        </label>
        <textarea id="cancel-reason" className="input min-h-20" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Changed my plans" />
      </ConfirmDialog>
    </div>
  );
}
