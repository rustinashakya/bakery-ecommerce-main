import { CalendarDays, MapPin, Store } from 'lucide-react';
import { formatScheduledDate, formatSlot } from '../../utils/format';
import { useSettings } from '../../context/SettingsContext';

export default function FulfillmentSummary({ order }) {
  const f = order.fulfillment || {};
  const a = f.address;
  const { settings } = useSettings();
  // Snapshot first (v1.2 `fulfillment.pickupLocation`); older orders fall back to the current setting.
  const pickupLocation = f.pickupLocation || settings?.pickupAddress || '';
  return (
    <div className="space-y-3 text-sm">
      <p className="flex items-start gap-2.5">
        <CalendarDays className="mt-0.5 size-4 shrink-0 text-terracotta" aria-hidden />
        <span>
          <span className="font-semibold">{f.type === 'pickup' ? 'Pickup' : 'Delivery'}</span> · {formatScheduledDate(f.scheduledDate, { year: 'numeric' })}, {formatSlot(f.timeSlot)}
        </span>
      </p>
      {f.type === 'pickup' ? (
        pickupLocation && <p className="flex items-start gap-2.5 text-ink-soft">
          <Store className="mt-0.5 size-4 shrink-0 text-terracotta" aria-hidden /> {pickupLocation}
        </p>
      ) : (
        a && (
          <p className="flex items-start gap-2.5 text-ink-soft">
            <MapPin className="mt-0.5 size-4 shrink-0 text-terracotta" aria-hidden />
            <span>
              {a.fullName} · {a.phone}
              <br />
              {a.street}, {a.area}, {a.city}
              {a.landmark ? ` (${a.landmark})` : ''}
            </span>
          </p>
        )
      )}
    </div>
  );
}
