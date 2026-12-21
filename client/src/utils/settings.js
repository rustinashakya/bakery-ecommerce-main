// Small display helpers over the public store settings (contract §3A.1). Copy only — never prices.

const toMinutes = (hm) => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};

const hourLabel = (mins) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${suffix}` : `${hh} ${suffix}`;
};

/** Earliest start → latest end across the enabled slot lists, e.g. "8 AM – 8 PM". */
export function slotSpanLabel(settings) {
  if (!settings) return '';
  const slots = [
    ...(settings.deliveryEnabled ? settings.deliverySlots || [] : []),
    ...(settings.pickupEnabled ? settings.pickupSlots || [] : []),
  ].filter((s) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(s));
  if (!slots.length) return '';
  const starts = slots.map((s) => toMinutes(s.split('-')[0]));
  const ends = slots.map((s) => toMinutes(s.split('-')[1]));
  return `${hourLabel(Math.min(...starts))} – ${hourLabel(Math.max(...ends))}`;
}

/** Fraction → percentage label, e.g. "13%" or "12.5%". */
export function percentLabel(rate) {
  if (typeof rate !== 'number') return '';
  return `${Number((rate * 100).toFixed(2))}%`;
}

/** Joins a list as "A, B & C". */
export function listLabel(items = []) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

/** '' | relative "/…" | https://… → { internal, href } or null. */
export function settingsLink(url) {
  if (!url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return { internal: true, href: url };
  if (/^https:\/\//.test(url)) return { internal: false, href: url };
  return null;
}

/** Bytes → "5 MB". */
export const mbLabel = (bytes) => (bytes ? `${Number((bytes / (1024 * 1024)).toFixed(1))} MB` : '');

/** "image/jpeg" list → "JPEG, PNG or WEBP". */
export const mimeLabel = (mimes = []) => {
  const names = mimes.map((m) => m.split('/')[1]?.toUpperCase()).filter(Boolean);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
};

export const whatsappHref = (number) => {
  const digits = String(number || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : null;
};
