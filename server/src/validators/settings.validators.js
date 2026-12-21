import { z } from 'zod';
import { SLOT_RE } from '../config/settingsDefaults.js';

// PUT /admin/settings — contract §13.14. Every field optional (partial update); unknown keys stripped.
// Cross-field rules are checked on the merged document in settings.service (crossFieldIssues).

const int = (min, max) => z.number().int().min(min).max(max);
const trimmed = (max, min = 0) => z.string().trim().min(min).max(max);
const RELATIVE_OR_HTTPS = /^(\/(?!\/)\S*|https:\/\/\S+)?$/;
const linkUrl = z.string().trim().max(300).regex(RELATIVE_OR_HTTPS, 'Use a relative path starting with "/" or an https:// URL');
const httpsOrEmpty = z.string().trim().max(300).regex(/^(https:\/\/\S+)?$/, 'Must be an https:// URL');
const phoneOrEmpty = z.string().trim().max(20).regex(/^(\+?[0-9 -]{7,20})?$/, 'Invalid phone number');
const emailOrEmpty = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === '' || z.email().safeParse(v).success, 'Invalid email address');

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const slotList = z
  .array(z.string().trim().regex(SLOT_RE, 'Use HH:MM-HH:MM (24h)'))
  .min(1, 'At least one slot is required')
  .max(12, 'At most 12 slots')
  .superRefine((slots, ctx) => {
    const parsed = slots.map((s, i) => ({ s, i, start: toMin(s.slice(0, 5)), end: toMin(s.slice(6)) }));
    const seen = new Map();
    for (const p of parsed) {
      if (p.end <= p.start) ctx.addIssue({ code: 'custom', path: [p.i], message: 'Start must be before end' });
      else if (p.end - p.start < 30) ctx.addIssue({ code: 'custom', path: [p.i], message: 'Slots must be at least 30 minutes' });
      if (seen.has(p.s)) ctx.addIssue({ code: 'custom', path: [p.i], message: `Duplicate of ${p.s}` });
      seen.set(p.s, p.i);
    }
    const sorted = [...parsed].sort((a, b) => a.start - b.start || a.end - b.end);
    for (let k = 1; k < sorted.length; k += 1) {
      const prev = sorted[k - 1];
      const cur = sorted[k];
      if (cur.s !== prev.s && cur.start < prev.end) {
        ctx.addIssue({ code: 'custom', path: [cur.i], message: `Overlaps ${prev.s}` });
      }
    }
  });

const cityList = z
  .array(trimmed(40, 2))
  .max(20, 'At most 20 cities')
  .superRefine((cities, ctx) => {
    const seen = new Set();
    cities.forEach((c, i) => {
      const k = c.toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: 'custom', path: [i], message: `Duplicate city ${c}` });
      seen.add(k);
    });
  });

const taxRate = z
  .number()
  .min(0)
  .max(0.5)
  .refine((v) => Math.abs(v * 10000 - Math.round(v * 10000)) < 1e-6, 'At most 4 decimal places');

export const settingsPatchSchema = z.object({
  deliveryEnabled: z.boolean().optional(),
  pickupEnabled: z.boolean().optional(),
  esewaEnabled: z.boolean().optional(),
  khaltiEnabled: z.boolean().optional(),
  stripeEnabled: z.boolean().optional(),
  codEnabled: z.boolean().optional(),
  pricesIncludeTax: z.boolean().optional(),
  deliveryFee: int(0, 5000).optional(),
  freeDeliveryThreshold: int(0, 100000).nullable().optional(),
  minDeliveryOrder: int(0, 100000).optional(),
  taxRate: taxRate.optional(),
  serviceableCities: cityList.optional(),
  defaultLeadTimeHours: int(0, 168).optional(),
  minPrepHours: int(0, 72).optional(),
  bookingWindowDays: int(1, 60).optional(),
  deliverySlots: slotList.optional(),
  pickupSlots: slotList.optional(),
  slotCapacity: int(1, 500).optional(),
  lowStockThreshold: int(0, 1000).optional(),
  inscriptionMaxLength: int(10, 120).optional(),
  customerCancellableStatuses: z
    .array(z.enum(['Pending', 'Confirmed']))
    .max(2)
    .refine((a) => new Set(a).size === a.length, 'Statuses must be unique')
    .optional(),
  onlinePaymentWindowMinutes: int(10, 120).optional(),
  // Deprecated alias (v1.2 name), mapped to onlinePaymentWindowMinutes in settings.service
  esewaPaymentWindowMinutes: int(10, 120).optional(),
  storeName: trimmed(60, 2).optional(),
  pickupAddress: trimmed(200, 5).optional(),
  storeHoursText: trimmed(120).optional(),
  contact: z
    .object({ phone: phoneOrEmpty.optional(), email: emailOrEmpty.optional(), whatsapp: phoneOrEmpty.optional() })
    .optional(),
  social: z
    .object({ instagram: httpsOrEmpty.optional(), facebook: httpsOrEmpty.optional(), tiktok: httpsOrEmpty.optional() })
    .optional(),
  announcement: z
    .object({
      enabled: z.boolean().optional(),
      text: trimmed(160).optional(),
      linkUrl: linkUrl.optional(),
      linkLabel: trimmed(40).optional(),
    })
    .optional(),
  seasonalBanner: z
    .object({
      enabled: z.boolean().optional(),
      eyebrow: trimmed(40).optional(),
      title: trimmed(80).optional(),
      body: trimmed(300).optional(),
      couponCode: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^([A-Z0-9]{3,20})?$/, 'Coupon code must be 3–20 letters or digits')
        .optional(),
      ctaLabel: trimmed(30).optional(),
      ctaUrl: linkUrl.optional(),
    })
    .optional(),
});

export default settingsPatchSchema;
