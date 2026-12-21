import { TIME_ZONE } from '../config/business';

const nprFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Single money formatter for the whole app: 1981 → "Rs. 1,981". */
export function formatNPR(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'Rs. 0';
  const sign = n < 0 ? '-' : '';
  return `${sign}Rs. ${nprFormatter.format(Math.abs(Math.round(n)))}`;
}

export function formatDate(iso, opts = {}) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE, ...opts });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TIME_ZONE,
  });
}

/** "YYYY-MM-DD" (Kathmandu local date) → "Thu, 17 Dec". Parsed as a calendar date, no TZ shift. */
export function formatScheduledDate(ymd, opts = {}) {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...opts });
}

/** "16:00-18:00" → "4:00 – 6:00 PM" */
export function formatSlot(slot) {
  if (!slot) return '';
  const [a, b] = slot.split('-');
  const to12 = (hm) => {
    const [h, m] = hm.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return { text: `${hh}:${String(m).padStart(2, '0')}`, suffix };
  };
  const s = to12(a);
  const e = to12(b);
  return s.suffix === e.suffix ? `${s.text} – ${e.text} ${e.suffix}` : `${s.text} ${s.suffix} – ${e.text} ${e.suffix}`;
}

export function pluralize(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Product lead time vs the store-wide prep floor (settings.minPrepHours, when known). */
export function leadTimeLabel(hours, minPrepHours) {
  const floor = typeof minPrepHours === 'number' ? minPrepHours : 0;
  if (hours > floor) return `Requires ${hours}h advance notice`;
  return floor > 0 ? `Available same day · ready in ${floor}h` : 'Available same day';
}

/** `isLowStock` comes from the API (threshold is an internal store setting — SPEC §17.1). */
export function stockLabel(stock, isLowStock = false) {
  if (stock <= 0) return { text: 'Sold out today', tone: 'danger' };
  if (isLowStock) return { text: `Only ${stock} left today`, tone: 'warning' };
  return { text: 'In stock', tone: 'success' };
}

/** Only allow relative in-app redirects (SPEC §14): must start with a single "/". */
export function safeRedirect(value, fallback = '/') {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}
