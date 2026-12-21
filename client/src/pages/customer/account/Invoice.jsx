import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import { LoadingBlock } from '../../../components/ui/Skeleton';
import useApi from '../../../hooks/useApi';
import { ordersApi } from '../../../api/services';
import { lineOptions } from '../../../utils/cart';
import { paymentLabel } from '../../../utils/payment';
import { formatDate, formatDateTime, formatNPR, formatScheduledDate, formatSlot } from '../../../utils/format';
import { useSettings } from '../../../context/SettingsContext';
import { percentLabel } from '../../../utils/settings';

/** US-O6: print-optimised invoice, no site chrome, window.print() from a button. */
export default function Invoice() {
  const { orderId } = useParams();
  const { data, loading, error, reload } = useApi(() => ordersApi.get(orderId), [orderId]);
  const { settings } = useSettings();
  const storeName = settings?.storeName || '';

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <LoadingBlock lines={10} />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const o = data.order;
  const p = o.pricing;
  const a = o.fulfillment?.address;
  const pickupLocation = o.fulfillment?.pickupLocation || settings?.pickupAddress || '';
  const row = 'flex justify-between py-1';

  return (
    <div className="min-h-screen bg-cream py-8 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-6 flex max-w-3xl items-center justify-between px-4">
        <Link to={`/account/orders/${o._id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> Back to order
        </Link>
        <Button onClick={() => window.print()}>
          <Printer className="size-4" /> Print invoice
        </Button>
      </div>

      <article className="mx-auto max-w-3xl bg-white p-8 shadow-soft sm:p-12 print:max-w-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-6">
          <div>
            <h1 className="text-3xl font-semibold">{storeName || 'Tax invoice'}</h1>
            {settings?.pickupAddress && <p className="mt-1 text-sm text-muted">{settings.pickupAddress}</p>}
            <p className="text-sm text-muted">PAN: 000000000</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-display text-2xl font-semibold">Tax Invoice</p>
            <p className="mt-1">
              <span className="text-muted">Order</span> <strong>{o.orderNumber}</strong>
            </p>
            <p>
              <span className="text-muted">Date</span> {formatDate(o.createdAt)}
            </p>
          </div>
        </header>

        <section className="grid gap-6 border-b border-line py-6 text-sm sm:grid-cols-2">
          <div>
            <h2 className="mb-1 font-sans text-xs font-semibold tracking-wide text-muted uppercase">Billed to</h2>
            <p className="font-semibold">{o.customer?.name}</p>
            <p>{o.customer?.email}</p>
            {o.customer?.phone && <p>{o.customer.phone}</p>}
          </div>
          <div>
            <h2 className="mb-1 font-sans text-xs font-semibold tracking-wide text-muted uppercase">{o.fulfillment?.type === 'pickup' ? 'Pickup' : 'Deliver to'}</h2>
            {o.fulfillment?.type === 'pickup' ? (
              <p>{pickupLocation}</p>
            ) : (
              a && (
                <p>
                  {a.fullName}, {a.phone}
                  <br />
                  {a.street}, {a.area}, {a.city}
                </p>
              )
            )}
            <p className="mt-1">
              {formatScheduledDate(o.fulfillment?.scheduledDate, { year: 'numeric' })}, {formatSlot(o.fulfillment?.timeSlot)}
            </p>
          </div>
        </section>

        <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs tracking-wide text-muted uppercase">
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Rate</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((it) => (
              <tr key={it._id} className="border-b border-line align-top">
                <td className="py-3">
                  <p className="font-semibold">{it.name}</p>
                  <p className="text-xs text-muted">{lineOptions(it).join(' · ')}</p>
                  {it.inscription && <p className="text-xs italic">Inscription: “{it.inscription}”</p>}
                </td>
                <td className="py-3 text-right tabular-nums">{it.quantity}</td>
                <td className="py-3 text-right tabular-nums">{formatNPR(it.unitPrice)}</td>
                <td className="py-3 text-right tabular-nums">{formatNPR(it.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        <div className="mt-6 ml-auto max-w-xs text-sm">
          <div className={row}>
            <span>Subtotal</span>
            <span className="tabular-nums">{formatNPR(p.subtotal)}</span>
          </div>
          {p.discount > 0 && (
            <div className={row}>
              <span>Discount{p.couponCode ? ` (${p.couponCode})` : ''}</span>
              <span className="tabular-nums">−{formatNPR(p.discount)}</span>
            </div>
          )}
          <div className={row}>
            <span>Taxable amount</span>
            <span className="tabular-nums">{formatNPR(p.taxableAmount ?? p.subtotal - p.discount)}</span>
          </div>
          <div className={row}>
            <span>
              VAT{typeof p.taxRate === 'number' ? ` (${percentLabel(p.taxRate)})` : ''}
              {p.pricesIncludeTax ? ' · included in prices' : ''}
            </span>
            <span className="tabular-nums">{formatNPR(p.tax)}</span>
          </div>
          <div className={row}>
            <span>Delivery</span>
            <span className="tabular-nums">{formatNPR(p.deliveryFee)}</span>
          </div>
          <div className={`${row} mt-2 border-t-2 border-ink pt-2 text-base font-semibold`}>
            <span>Total</span>
            <span className="tabular-nums">{formatNPR(p.total)}</span>
          </div>
        </div>

        <footer className="mt-10 border-t border-line pt-4 text-xs text-muted">
          <p>
            Payment: {paymentLabel(o.paymentMethod)} — {o.paymentStatus}
            {o.paidAt ? ` on ${formatDateTime(o.paidAt)}` : ''}
            {o.esewa?.refId ? ` · eSewa ref ${o.esewa.refId}` : ''}
            {o.paymentMethod === 'Khalti' && o.khalti?.transactionId ? ` · Khalti txn ${o.khalti.transactionId}` : ''}
            {o.paymentMethod === 'Stripe' && o.stripe?.paymentIntentId ? ` · ref ${o.stripe.paymentIntentId}` : ''}
          </p>
          <p className="mt-1">Thank you for choosing {storeName || 'us'}. All amounts in Nepalese Rupees (NPR).</p>
        </footer>
      </article>
    </div>
  );
}
