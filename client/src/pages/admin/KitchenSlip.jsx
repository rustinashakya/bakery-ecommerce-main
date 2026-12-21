import { useParams } from 'react-router-dom';
import { Printer, Truck, Store, StickyNote } from 'lucide-react';
import Button from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBlock } from '../../components/ui/Skeleton';
import KitchenItems from '../../components/order/KitchenItems';
import useApi from '../../hooks/useApi';
import { ordersApi } from '../../api/services';
import { paymentLabel, paymentName } from '../../utils/payment';
import { formatDateTime, formatNPR, formatScheduledDate } from '../../utils/format';

const slotText = (slot) => (slot ? slot.replace('-', '–') : '');

/**
 * /admin/orders/:orderId/slip — printable kitchen slip (SPEC §17.8). No site chrome, A5 page (fits A6 when
 * scaled), large type, no prices except the COD amount to collect. Renders only from the order snapshot.
 */
export default function KitchenSlip() {
  const { orderId } = useParams();
  const { data, loading, error, reload } = useApi(() => ordersApi.get(orderId), [orderId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <LoadingBlock lines={10} />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const o = data.order;
  const f = o.fulfillment || {};
  const isPickup = f.type === 'pickup';
  const a = f.address;

  return (
    <div className="min-h-screen bg-cream py-6 print:bg-white print:py-0">
      <style>{'@media print { @page { size: A5 portrait; margin: 8mm; } }'}</style>
      <div className="no-print mx-auto mb-4 flex max-w-xl items-center justify-between gap-3 px-4">
        <p className="text-sm text-muted">Kitchen slip · A5 (scale to fit for A6)</p>
        <Button onClick={() => window.print()}>
          <Printer className="size-4" /> Print slip
        </Button>
      </div>

      <article className="mx-auto max-w-xl bg-white p-6 text-ink shadow-soft print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b-4 border-ink pb-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-muted uppercase">Order</p>
            <h1 className="font-sans text-4xl font-extrabold tracking-tight">{o.orderNumber}</h1>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-xl border-4 px-3 py-2 text-xl font-extrabold uppercase ${isPickup ? 'border-sage text-sage' : 'border-terracotta-deep text-terracotta-deep'}`}>
            {isPickup ? <Store className="size-6" aria-hidden /> : <Truck className="size-6" aria-hidden />}
            {isPickup ? 'Pickup' : 'Delivery'}
          </span>
        </header>

        <section className="border-b-2 border-line py-4">
          <p className="text-xs font-semibold tracking-widest text-muted uppercase">Due</p>
          <p className="text-3xl font-extrabold">
            {formatScheduledDate(f.scheduledDate)} · {slotText(f.timeSlot)}
          </p>
          <p className="mt-2 text-lg">
            <strong>{o.customer?.name}</strong>
            {o.customer?.phone ? ` · ${o.customer.phone}` : a?.phone ? ` · ${a.phone}` : ''}
          </p>
        </section>

        <section className="py-4" aria-label="Items">
          <KitchenItems items={o.items} large />
        </section>

        {o.notes && (
          <section className="mb-4 rounded-xl border-2 border-honey bg-honey-light p-4 text-lg text-[#5a3a0a]">
            <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide uppercase">
              <StickyNote className="size-4" aria-hidden /> Order notes
            </p>
            <p className="mt-1 font-semibold">{o.notes}</p>
          </section>
        )}

        {!isPickup && a && (
          <section className="border-t-2 border-line py-3 text-lg">
            <p className="text-xs font-semibold tracking-widest text-muted uppercase">Deliver to</p>
            <p>
              <strong>{a.fullName}</strong> · {a.phone}
            </p>
            <p>
              {a.street}, <strong>{a.area}, {a.city}</strong>
            </p>
            {a.landmark && <p>Landmark: {a.landmark}</p>}
          </section>
        )}

        <section className="border-t-4 border-ink pt-3 text-xl font-extrabold">
          {o.isPaid ? `Paid (${paymentLabel(o.paymentMethod)})` : o.paymentMethod === 'COD' ? `COD — collect ${formatNPR(o.pricing?.total)}` : `Awaiting ${paymentName(o.paymentMethod)} payment`}
          {o.status === 'Cancelled' && <span className="ml-2 rounded bg-danger px-2 py-0.5 text-base text-white">CANCELLED</span>}
        </section>
        <p className="mt-3 text-xs text-muted">Printed {formatDateTime(new Date().toISOString())}</p>
      </article>
    </div>
  );
}
