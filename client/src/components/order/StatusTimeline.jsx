import { Check, XCircle } from 'lucide-react';
import { formatDateTime } from '../../utils/format';

// SPEC US-O4
const DELIVERY_STEPS = ['Pending', 'Confirmed', 'Baking', 'Out for Delivery', 'Delivered'];
const PICKUP_STEPS = ['Pending', 'Confirmed', 'Baking', 'Ready for Pickup', 'Delivered'];
const LABELS = { Pending: 'Order placed', Delivered: 'Delivered' };

export default function StatusTimeline({ order }) {
  const isPickup = order.fulfillment?.type === 'pickup';
  const steps = isPickup ? PICKUP_STEPS : DELIVERY_STEPS;
  const history = order.statusHistory || [];
  const at = (s) => [...history].reverse().find((h) => h.status === s)?.at;

  if (order.status === 'Cancelled') {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-danger/20 bg-danger-light p-4">
        <XCircle className="mt-0.5 size-6 shrink-0 text-danger" aria-hidden />
        <div>
          <p className="font-semibold text-danger">Order cancelled</p>
          <p className="text-sm text-ink-soft">
            {formatDateTime(order.cancelledAt || at('Cancelled'))}
            {order.cancelReason ? ` · ${order.cancelReason}` : ''}
          </p>
        </div>
      </div>
    );
  }

  const currentIdx = steps.indexOf(order.status);
  return (
    <ol className="relative grid gap-0 sm:grid-cols-5" aria-label="Order progress">
      {steps.map((s, i) => {
        const done = i <= currentIdx;
        const current = i === currentIdx;
        const label = s === 'Delivered' && isPickup ? 'Picked up' : LABELS[s] || s;
        return (
          <li key={s} className="relative flex gap-3 pb-6 sm:flex-col sm:items-center sm:pb-0 sm:text-center" aria-current={current ? 'step' : undefined}>
            {i < steps.length - 1 && (
              <span
                className={`absolute top-8 bottom-0 left-[15px] w-0.5 sm:top-[15px] sm:right-[-50%] sm:bottom-auto sm:left-1/2 sm:h-0.5 sm:w-auto ${i < currentIdx ? 'bg-sage' : 'bg-line'}`}
                aria-hidden
              />
            )}
            <span className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-sage bg-sage text-white' : 'border-line bg-white text-muted'} ${current ? 'ring-4 ring-sage/20' : ''}`}>
              {done ? <Check className="size-4" aria-hidden /> : <span className="text-xs font-semibold">{i + 1}</span>}
            </span>
            <span className="sm:mt-2">
              <span className={`block text-sm font-semibold ${done ? 'text-ink' : 'text-muted'}`}>{label}</span>
              {done && at(s) && <span className="block text-xs text-muted">{formatDateTime(at(s))}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
