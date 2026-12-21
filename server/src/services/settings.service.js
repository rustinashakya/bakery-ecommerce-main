import env from '../config/env.js';
import {
  ALLOWED_IMAGE_MIME,
  MAX_ADDRESSES,
  MAX_CART_LINES,
  MAX_LINE_QTY,
  MAX_PRODUCT_IMAGES,
  MAX_UPLOAD_BYTES,
  ORDER_NOTES_MAX,
  PASSWORD_RESET_TTL_MIN,
  TIME_ZONE,
} from '../config/business.js';
import { SETTINGS_KEY, cloneSettingsDefaults } from '../config/settingsDefaults.js';
import StoreSettings from '../models/StoreSettings.js';
import AppError from '../utils/AppError.js';

// SPEC §17.2 — in-process cache, 30 s. updateSettings() invalidates immediately.
export const SETTINGS_CACHE_TTL_MS = 30 * 1000;

const NESTED_KEYS = ['contact', 'social', 'announcement', 'seasonalBanner'];
const INTERNAL_KEYS = ['_id', 'key', '__v', 'updatedBy', 'createdAt'];
const ADMIN_ONLY_KEYS = ['lowStockThreshold', 'slotCapacity'];

let cache = null; // { value, at }
let inflight = null;
let lastKnown = null; // survives TTL expiry so peekSettings() never falls back to defaults mid-run

export const LIMITS = Object.freeze({
  maxLineQty: MAX_LINE_QTY,
  maxCartLines: MAX_CART_LINES,
  maxAddresses: MAX_ADDRESSES,
  orderNotesMax: ORDER_NOTES_MAX,
  maxProductImages: MAX_PRODUCT_IMAGES,
  maxUploadBytes: MAX_UPLOAD_BYTES,
  allowedImageMime: [...ALLOWED_IMAGE_MIME],
  passwordResetTtlMinutes: PASSWORD_RESET_TTL_MIN,
});

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
}

/** Fill any field missing from a stored doc (e.g. added after it was created) with its default. */
function withDefaults(doc) {
  const d = cloneSettingsDefaults();
  const out = { ...d, ...doc };
  // v1.3 rename: esewaPaymentWindowMinutes → onlinePaymentWindowMinutes (old docs read as fallback)
  if (doc && doc.onlinePaymentWindowMinutes == null && doc.esewaPaymentWindowMinutes != null) {
    out.onlinePaymentWindowMinutes = doc.esewaPaymentWindowMinutes;
  }
  delete out.esewaPaymentWindowMinutes;
  for (const k of NESTED_KEYS) out[k] = { ...d[k], ...(doc?.[k] || {}) };
  return out;
}

/**
 * Settings as the shop sees them: eSewa counts as on only when ESEWA_ENABLED is on too,
 * and Stripe only when it has a key. Applied when reading, so the admin's stored choice is kept.
 */
const effective = (s) =>
  Object.freeze({
    ...s,
    esewaEnabled: s.esewaEnabled && env.ESEWA_ENABLED,
    esewaAvailable: env.ESEWA_ENABLED,
    stripeEnabled: s.stripeEnabled && !!env.STRIPE_SECRET_KEY,
    stripeAvailable: !!env.STRIPE_SECRET_KEY,
    stripeTestMode: /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY),
  });

async function loadFromDb() {
  const defaults = cloneSettingsDefaults();
  const run = () =>
    StoreSettings.findOneAndUpdate(
      { key: SETTINGS_KEY },
      { $setOnInsert: { ...defaults, key: SETTINGS_KEY, updatedBy: null, createdAt: new Date(), updatedAt: new Date() } },
      // timestamps:false so a cache refill never bumps updatedAt
      { upsert: true, returnDocument: 'after', lean: true, setDefaultsOnInsert: false, timestamps: false },
    );
  let doc;
  try {
    doc = await run();
  } catch (err) {
    if (err?.code !== 11000) throw err; // concurrent first upsert — the other one won
    doc = await StoreSettings.findOne({ key: SETTINGS_KEY }).lean();
  }
  if (doc && doc.esewaPaymentWindowMinutes !== undefined) {
    // one-time migration of the renamed field (no-op once done)
    const minutes = doc.onlinePaymentWindowMinutes ?? doc.esewaPaymentWindowMinutes;
    await StoreSettings.updateOne(
      { key: SETTINGS_KEY },
      { $set: { onlinePaymentWindowMinutes: minutes }, $unset: { esewaPaymentWindowMinutes: 1 } },
      { timestamps: false, strict: false },
    );
    doc = { ...doc, onlinePaymentWindowMinutes: minutes };
    delete doc.esewaPaymentWindowMinutes;
  }
  return withDefaults(doc);
}

/**
 * Current store settings as a plain, frozen object (do not mutate).
 * Upserts the default document on first use. Cached for 30 s.
 */
export async function getSettings() {
  if (cache && Date.now() - cache.at < SETTINGS_CACHE_TTL_MS) return effective(cache.value);
  if (!inflight) {
    inflight = loadFromDb()
      .then((value) => {
        cache = { value: deepFreeze(value), at: Date.now() };
        lastKnown = cache.value;
        return cache.value;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return effective(await inflight);
}

export function invalidateSettingsCache() {
  cache = null;
  lastKnown = null;
}

const frozenDefaults = deepFreeze(withDefaults({}));

/**
 * Synchronous accessor for serializers: the most recently loaded settings (every /api request
 * loads them through the attachSettings middleware), or the defaults if nothing is loaded yet.
 */
export function peekSettings() {
  return effective(cache?.value || lastKnown || frozenDefaults);
}

/** Ensure the singleton exists (used by the seed). */
export async function ensureSettings() {
  invalidateSettingsCache();
  return getSettings();
}

// ── Serialisation ──
export function toPublicSettings(s) {
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (INTERNAL_KEYS.includes(k) || ADMIN_ONLY_KEYS.includes(k)) continue;
    out[k] = v;
  }
  return { settings: out, timeZone: TIME_ZONE, limits: LIMITS };
}

export async function getPublicSettings() {
  return toPublicSettings(await getSettings());
}

async function adminView() {
  const doc = await StoreSettings.findOne({ key: SETTINGS_KEY }).populate('updatedBy', 'name').lean();
  const s = effective(withDefaults(doc || {}));
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (['_id', 'key', '__v'].includes(k)) continue;
    out[k] = v;
  }
  out.updatedBy = doc?.updatedBy ? { _id: doc.updatedBy._id, name: doc.updatedBy.name } : null;
  return { settings: out, timeZone: TIME_ZONE, limits: LIMITS };
}

export async function getAdminSettings() {
  await getSettings(); // make sure the singleton exists
  return adminView();
}

// ── Cross-field rules (SPEC §17.2), applied to the merged result ──
export function crossFieldIssues(s) {
  const issues = [];
  if (!s.deliveryEnabled && !s.pickupEnabled) {
    issues.push({ field: 'pickupEnabled', message: 'Enable delivery or pickup' });
  }
  if (!s.esewaEnabled && !s.khaltiEnabled && !s.stripeEnabled && !s.codEnabled) {
    issues.push({ field: 'codEnabled', message: `Enable at least one payment method (${s.stripeAvailable ? 'Card, ' : ''}${s.esewaAvailable ? 'eSewa, ' : ''}Khalti or Cash on Delivery)` });
  }
  if (s.deliveryEnabled && (!Array.isArray(s.serviceableCities) || s.serviceableCities.length < 1)) {
    issues.push({ field: 'serviceableCities', message: 'Add at least one serviceable city while delivery is enabled' });
  }
  const a = s.announcement || {};
  if (a.enabled && (a.text || '').trim().length < 3) {
    issues.push({ field: 'announcement.text', message: 'Announcement text is required (at least 3 characters)' });
  }
  if ((a.linkUrl || '') !== '' && (a.linkLabel || '').trim() === '') {
    issues.push({ field: 'announcement.linkLabel', message: 'Link label is required when a link is set' });
  }
  const b = s.seasonalBanner || {};
  if (b.enabled && (b.title || '').trim() === '') {
    issues.push({ field: 'seasonalBanner.title', message: 'Banner title is required when the banner is enabled' });
  }
  return issues;
}

const slotStartMin = (slot) => {
  const [h, m] = slot.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
};
export const sortSlots = (slots) => [...slots].sort((x, y) => slotStartMin(x) - slotStartMin(y));

/**
 * Partial update (contract §13.14). `patch` has already been validated field-by-field
 * (unknown keys stripped). Nested objects merge key by key; arrays replace whole.
 */
export async function updateSettings(rawPatch, adminId) {
  const { esewaPaymentWindowMinutes: legacyWindow, ...patch } = rawPatch || {};
  if (patch.onlinePaymentWindowMinutes === undefined && legacyWindow !== undefined) patch.onlinePaymentWindowMinutes = legacyWindow;
  // While a method is unavailable the admin form shows it as off; don't save that over the stored choice.
  if (!env.ESEWA_ENABLED) delete patch.esewaEnabled;
  if (!env.STRIPE_SECRET_KEY) delete patch.stripeEnabled;
  await getSettings(); // ensure singleton
  const doc = await StoreSettings.findOne({ key: SETTINGS_KEY });
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) continue;
    if (NESTED_KEYS.includes(k) && v && typeof v === 'object') {
      for (const [nk, nv] of Object.entries(v)) if (nv !== undefined) doc.set(`${k}.${nk}`, nv);
    } else if (k === 'deliverySlots' || k === 'pickupSlots') {
      doc.set(k, sortSlots(v));
    } else {
      doc.set(k, v);
    }
  }
  const merged = effective(withDefaults(doc.toObject()));
  const issues = crossFieldIssues(merged);
  if (issues.length) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid store settings', issues);
  doc.updatedBy = adminId || null;
  await doc.save();
  invalidateSettingsCache();
  await getSettings(); // refill so this process sees the change immediately
  return adminView();
}

export default {
  getSettings,
  invalidateSettingsCache,
  updateSettings,
  getPublicSettings,
  getAdminSettings,
  ensureSettings,
};
