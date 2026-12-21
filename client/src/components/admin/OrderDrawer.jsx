import { useState } from 'react';
import { PenLine, Banknote, Undo2, Mail, Phone, AlertTriangle, Printer, Store, Truck } from 'lucide-react';
import SlideOverDrawer from '../ui/SlideOverDrawer';
import Button from '../ui/Button';
import { OrderStatusBadge, PaymentStatusBadge } from '../ui/Badge';
import ErrorState from '../ui/ErrorState';
import { LoadingBlock } from '../ui/Skeleton';
import OrderItems from '../order/OrderItems';
import OrderPricing from '../order/OrderPricing';
import FulfillmentSummary from '../order/FulfillmentSummary';
import KitchenItems from '../order/KitchenItems';
import useApi from '../../hooks/useApi';
import { adminApi, esewaApi, khaltiApi, ordersApi, stripeApi } from '../../api/services';
import { useToast } from '../../context/ToastContext';
import { ONLINE_PAYMENT_METHODS, allowedNextStatuses } from '../../config/business';
import { formatDateTime, formatScheduledDate, formatSlot } from '../../utils/format';

export default function OrderDrawer({ orderId, onClose, onChanged }) {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => ordersApi.get(orderId), [orderId]);
  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [busy, setBusy] = useState('');
  const order = data?.order;

  const apply = async (key, fn) => {
    setBusy(key);
    try {
      const res = await fn();
      if (res.data?.order) setData({ order: res.data.order });
      toast.success(res.message || 'Order updated');
      onChanged?.();
      return res;
    } catch (err) {
      toast.error(err);
      if (err.status === 409) reload();
      return null;
    } finally {
      setBusy('');
    }
  };

  const isOnline = ONLINE_PAYMENT_METHODS.includes(order?.paymentMethod);
  const options = allowedNextStatuses(order).filter((s) => !(s === 'Confirmed' && isOnline && !order.isPaid));
  const updateStatus = async () => {
    if (!nextStatus) return;
    const res = await apply('status', () => adminApi.setOrderStatus(order._id, nextStatus, note.trim()));
    if (res) {
      setNextStatus('');
      setNote('');
    }
  };
  const inscriptions = order?.items?.filter((i) => i.inscription) || [];
  const isPickup = order?.fulfillment?.type === 'pickup';

  return (
    <SlideOverDrawer open onClose={onClose} width="max-w-2xl" title={order ? `Order ${order.orderNumber}` : 'Order'} subtitle={order ? `Placed ${formatDateTime(order.createdAt)}` : undefined}>
      {loading && !order ? (
        <div className="p-6">
          <LoadingBlock lines={10} />
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <div className="space-y-6 p-5 sm:p-6">
          <div className="flex flex-wrap gap-2">
            <OrderStatusBadge status={order.status} fulfillmentType={order.fulfillment?.type} />
            <PaymentStatusBadge status={order.paymentStatus} method={order.paymentMethod} />
            {order.stockShortfall && (
              <span className="inline-flex items-center gap-1 rounded-full bg-danger px-2.5 py-1 text-xs font-bold text-white">
                <AlertTriangle className="size-3.5" aria-hidden /> Stock shortfall
              </span>
            )}
          </div>

          <section className="rounded-2xl border-2 border-ink/80 bg-white p-4" aria-label="For the kitchen">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-extrabold uppercase ${isPickup ? 'bg-sage-light text-sage' : 'bg-terracotta-light text-terracotta-deep'}`}>
                  {isPickup ? <Store className="size-4" aria-hidden /> : <Truck className="size-4" aria-hidden />}
                  {isPickup ? 'Pickup' : 'Delivery'}
                </p>
                <p className="mt-2 text-2xl font-bold">
                  {formatScheduledDate(order.fulfillment?.scheduledDate)} · {formatSlot(order.fulfillment?.timeSlot)}
                </p>
                {inscriptions.length > 0 && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-bold tracking-wide text-terracotta-deep uppercase">
                    <PenLine className="size-3.5" aria-hidden /> {inscriptions.length} inscription{inscriptions.length > 1 ? 's' : ''} to pipe
                  </p>
                )}
              </div>
              <Button size="sm" variant="dark" href={`/admin/orders/${order._id}/slip`} target="_blank" rel="noopener">
                <Printer className="size-4" /> Print kitchen slip
              </Button>
            </div>
            <div className="mt-3 border-t border-line">
              <KitchenItems items={order.items} />
            </div>
            {order.notes && <p className="mt-2 rounded-xl bg-honey-light px-3 py-2 text-sm font-semibold text-[#7a4f0f]">Note: “{order.notes}”</p>}
          </section>

          {(options.length > 0 || (order.paymentMethod === 'COD' && !order.isPaid && order.status !== 'Cancelled') || order.paymentStatus === 'Refund Due' || (isOnline && !order.isPaid && order.status === 'Pending')) && (
            <section className="card space-y-3 p-4" aria-label="Actions">
              {options.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <label className="text-sm">
                    <span className="label">Move to</span>
                    <select className="input" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                      <option value="">Choose status…</option>
                      {options.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm">
                    <span className="label">{nextStatus === 'Cancelled' ? 'Cancellation reason' : 'Note (optional)'}</span>
                    <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Shown in the order’s status history" />
                  </label>
                  <Button onClick={updateStatus} disabled={!nextStatus} loading={busy === 'status'} variant={nextStatus === 'Cancelled' ? 'danger' : 'primary'}>
                    Update
                  </Button>
                </div>
              )}
              {order.paymentMethod === 'Stripe' && !order.isPaid && order.status === 'Pending' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>Awaiting card payment — can’t be confirmed until paid.</span>
                  {order.stripe?.sessionId && (
                    <Button
                      size="xs"
                      variant="secondary"
                      loading={busy === 'stripe'}
                      onClick={() =>
                        apply('stripe', () =>
                          stripeApi
                            .verify(order.stripe.sessionId)
                            .then(() => {
                              reload();
                              return { message: 'Card payment confirmed' };
                            })
                            .catch((err) => {
                              if (err.code === 'PAYMENT_NOT_COMPLETE') {
                                reload();
                                return { message: `Stripe status: ${err.field('stripeStatus') || 'not completed'}` };
                              }
                              throw err;
                            }),
                        )
                      }
                    >
                      Check Stripe status
                    </Button>
                  )}
                </div>
              )}
              {order.paymentMethod === 'Khalti' && !order.isPaid && order.status === 'Pending' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>Awaiting Khalti payment — can’t be confirmed until paid.</span>
                  {order.khalti?.pidx && (
                    <Button
                      size="xs"
                      variant="secondary"
                      loading={busy === 'khalti'}
                      onClick={() =>
                        apply('khalti', () =>
                          khaltiApi
                            .verify(order.khalti.pidx)
                            .then((r) => {
                              reload();
                              return { message: r.status === 202 ? `Khalti status: ${r.data?.khaltiStatus || 'Pending'}` : 'Khalti payment confirmed' };
                            })
                            .catch((err) => {
                              if (err.code === 'PAYMENT_NOT_COMPLETE') {
                                reload();
                                return { message: `Khalti status: ${err.field('khaltiStatus') || 'not completed'}` };
                              }
                              throw err;
                            }),
                        )
                      }
                    >
                      Check Khalti status
                    </Button>
                  )}
                </div>
              )}
              {order.paymentMethod === 'eSewa' && !order.isPaid && order.status === 'Pending' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>Awaiting eSewa payment — can’t be confirmed until paid.</span>
                  <Button size="xs" variant="secondary" loading={busy === 'esewa'} onClick={() => apply('esewa', () => esewaApi.status(order._id).then((r) => { reload(); return { message: `eSewa status: ${r.data.esewaStatus}` }; }))}>
                    Check eSewa status
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {order.paymentMethod === 'COD' && !order.isPaid && order.status !== 'Cancelled' && (
                  <Button size="sm" variant="sage" loading={busy === 'paid'} onClick={() => apply('paid', () => adminApi.markPaid(order._id))}>
                    <Banknote className="size-4" /> Mark COD paid
                  </Button>
                )}
                {order.paymentStatus === 'Refund Due' && (
                  <div className="flex w-full flex-wrap items-end gap-2">
                    <label className="min-w-56 flex-1 text-sm">
                      <span className="label">Refund note (optional)</span>
                      <input className="input" value={refundNote} maxLength={300} onChange={(e) => setRefundNote(e.target.value)} placeholder={order.paymentMethod === 'Stripe' ? 'Refunded in the Stripe dashboard, ref …' : `Refunded via ${order.paymentMethod === 'Khalti' ? 'Khalti' : 'eSewa'} merchant portal, ref …`} />
                    </label>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy === 'refund'}
                      onClick={async () => {
                        const res = await apply('refund', () => adminApi.markRefunded(order._id, refundNote.trim()));
                        if (res) setRefundNote('');
                      }}
                    >
                      <Undo2 className="size-4" /> Mark refunded
                    </Button>
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="card p-4 text-sm">
              <p className="font-semibold">{order.customer?.name}</p>
              <p className="mt-1 flex items-center gap-1.5 text-ink-soft">
                <Mail className="size-3.5" aria-hidden />
                <a href={`mailto:${order.customer?.email}`} className="hover:underline">
                  {order.customer?.email}
                </a>
              </p>
              {order.customer?.phone && (
                <p className="flex items-center gap-1.5 text-ink-soft">
                  <Phone className="size-3.5" aria-hidden />
                  <a href={`tel:${order.customer.phone}`} className="hover:underline">
                    {order.customer.phone}
                  </a>
                </p>
              )}
            </div>
            <div className="card p-4">
              <FulfillmentSummary order={order} />
            </div>
          </section>

          <section className="card px-4" aria-label="Items">
            <OrderItems items={order.items} linkProducts={false} />
          </section>
          <section className="card p-4" aria-label="Pricing">
            <OrderPricing order={order} />
            {order.esewa?.refId && <p className="mt-3 text-xs text-muted">eSewa ref {order.esewa.refId} · txn {order.esewa.transactionCode}</p>}
            {order.stripe?.sessionId && (
              <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl bg-cream px-3 py-2 text-xs" aria-label="Stripe details">
                <dt className="text-muted">Payment intent</dt>
                <dd className="break-all font-mono">{order.stripe.paymentIntentId || '—'}</dd>
                <dt className="text-muted">Checkout session</dt>
                <dd className="break-all font-mono">{order.stripe.sessionId}</dd>
                <dt className="text-muted">Stripe status</dt>
                <dd>{order.stripe.status || '—'}</dd>
                {order.stripe.attempts?.length > 1 && (
                  <>
                    <dt className="text-muted">Attempts</dt>
                    <dd>{order.stripe.attempts.length}</dd>
                  </>
                )}
              </dl>
            )}
            {order.khalti && (order.khalti.pidx || order.khalti.transactionId) && (
              <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl bg-cream px-3 py-2 text-xs" aria-label="Khalti details">
                <dt className="text-muted">Khalti pidx</dt>
                <dd className="break-all font-mono">{order.khalti.pidx || '—'}</dd>
                <dt className="text-muted">Transaction ID</dt>
                <dd className="break-all font-mono">{order.khalti.transactionId || '—'}</dd>
                <dt className="text-muted">Payer mobile</dt>
                <dd>{order.khalti.mobile || '—'}</dd>
                {order.khalti.lookupStatus && (
                  <>
                    <dt className="text-muted">Lookup status</dt>
                    <dd>{order.khalti.lookupStatus}</dd>
                  </>
                )}
                {order.khalti.attempts?.length > 1 && (
                  <>
                    <dt className="text-muted">Attempts</dt>
                    <dd>{order.khalti.attempts.length}</dd>
                  </>
                )}
              </dl>
            )}
          </section>

          <section aria-label="History">
            <h3 className="mb-3 text-lg font-semibold">History</h3>
            <ol className="space-y-3 border-l-2 border-line pl-4">
              {[...(order.statusHistory || [])].reverse().map((h, i) => (
                <li key={i} className="relative text-sm">
                  <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-terracotta" aria-hidden />
                  <p>
                    <span className="font-semibold">{h.status}</span> <span className="text-xs text-muted">by {h.byRole} · {formatDateTime(h.at)}</span>
                  </p>
                  {h.note && <p className="text-ink-soft">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </SlideOverDrawer>
  );
}
