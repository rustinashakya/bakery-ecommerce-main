import { Truck } from 'lucide-react';
import { formatNPR } from '../../utils/format';

/** Displays the server-computed `pricing` (contract §2.6 / §2.8). Never computes money client-side. */
export default function PriceBreakdown({ pricing, couponCode, showDeliveryNote = true, className = '' }) {
  if (!pricing) return null;
  const isPickup = pricing.fulfillmentType === 'pickup';
  // Percent label from the server snapshot; up to 2 decimals (e.g. 13 or 12.5).
  const ratePct = typeof pricing.taxRate === 'number' ? Number((pricing.taxRate * 100).toFixed(2)) : null;
  const freeThreshold = pricing.freeDeliveryThreshold;
  const row = 'flex items-center justify-between gap-4';
  return (
    <div className={`space-y-2.5 text-sm ${className}`}>
      <div className={row}>
        <span className="text-ink-soft">Subtotal</span>
        <span className="tabular-nums">{formatNPR(pricing.subtotal)}</span>
      </div>
      {pricing.discount > 0 && (
        <div className={`${row} text-sage`}>
          <span>Discount{couponCode ? ` (${couponCode})` : ''}</span>
          <span className="tabular-nums">−{formatNPR(pricing.discount)}</span>
        </div>
      )}
      <div className={row}>
        <span className="text-ink-soft">
          VAT{ratePct !== null ? ` (${ratePct}%)` : ''}
          {pricing.pricesIncludeTax ? ' · included' : ''}
        </span>
        <span className="tabular-nums">{formatNPR(pricing.tax)}</span>
      </div>
      <div className={row}>
        <span className="text-ink-soft">{isPickup ? 'Pickup' : 'Delivery'}</span>
        <span className="tabular-nums">{isPickup || pricing.deliveryFee === 0 ? 'Free' : formatNPR(pricing.deliveryFee)}</span>
      </div>
      {showDeliveryNote && !isPickup && pricing.subtotal > 0 && typeof freeThreshold === 'number' && (
        <p className="flex items-center gap-1.5 rounded-lg bg-sage-light/60 px-2.5 py-1.5 text-xs text-sage">
          <Truck className="size-3.5 shrink-0" aria-hidden />
          {pricing.amountToFreeDelivery > 0
            ? `Add ${formatNPR(pricing.amountToFreeDelivery)} more for free delivery (orders of ${formatNPR(freeThreshold)}+ after discounts).`
            : 'You’ve unlocked free delivery!'}
        </p>
      )}
      <div className={`${row} border-t border-line pt-3 text-base font-semibold`}>
        <span>Total</span>
        <span className="font-display text-xl tabular-nums">{formatNPR(pricing.total)}</span>
      </div>
    </div>
  );
}
