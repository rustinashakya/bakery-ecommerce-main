// SPEC US-K1: localStorage key `bakery_guest_cart` = { version: 1, items: GuestCartItem[] }
export const GUEST_CART_KEY = 'bakery_guest_cart';

const OPTION_KEYS = ['flavor', 'sponge', 'frosting', 'inscription'];

// Per-line quantity cap comes from the server (`GET /api/settings` → limits.maxLineQty). The client never
// hardcodes it; until settings load, quantities are left as stored and the server clamps/validates them.
let maxLineQty = null;

/** Wired by SettingsContext once `limits` are known. */
export function setGuestCartLimits(limits) {
  const n = Number(limits?.maxLineQty);
  maxLineQty = Number.isInteger(n) && n > 0 ? n : null;
}

const capQty = (q) => (maxLineQty ? Math.min(q, maxLineQty) : q);

/** SPEC §17.5: trim, then collapse internal whitespace runs to one space. Case is preserved. */
export function normalizeInscription(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

const normalizeOption = (key, value) =>
  key === 'inscription' ? normalizeInscription(value) : typeof value === 'string' ? value.trim() : '';

/** SPEC §17.5 line key: `productId|variantId|flavor|sponge|frosting|normalizedInscription` (case-sensitive). */
export function guestLineKey(line) {
  return [line.productId || '', line.variantId || '', ...OPTION_KEYS.map((k) => normalizeOption(k, line[k]))].join('|');
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { productId, variantId } = raw;
  const quantity = Math.trunc(Number(raw.quantity));
  if (!/^[a-f\d]{24}$/i.test(productId || '') || !/^[a-f\d]{24}$/i.test(variantId || '')) return null;
  if (!Number.isFinite(quantity) || quantity < 1) return null;
  const item = { productId, variantId, quantity: capQty(quantity) };
  for (const k of OPTION_KEYS) {
    const v = normalizeOption(k, raw[k]);
    if (v) item[k] = v;
  }
  return item;
}

/** Merges stored lines that share a key (e.g. older carts saved before inscription normalization). */
function dedupe(items) {
  const byKey = new Map();
  for (const item of items) {
    const key = guestLineKey(item);
    const existing = byKey.get(key);
    if (existing) existing.quantity = capQty(existing.quantity + item.quantity);
    else byKey.set(key, { ...item });
  }
  return [...byKey.values()];
}

export function readGuestCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || 'null');
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.items)) return [];
    return dedupe(parsed.items.map(normalizeItem).filter(Boolean));
  } catch {
    return [];
  }
}

export function writeGuestCart(items) {
  try {
    if (!items.length) localStorage.removeItem(GUEST_CART_KEY);
    else localStorage.setItem(GUEST_CART_KEY, JSON.stringify({ version: 1, items }));
  } catch {
    /* storage full or disabled — cart just won't persist */
  }
}

export function clearGuestCart() {
  try {
    localStorage.removeItem(GUEST_CART_KEY);
  } catch {
    /* ignore */
  }
}

/** SPEC §17.5 line identity (same normalized key as the server). */
export function sameLine(a, b) {
  return guestLineKey(a) === guestLineKey(b);
}

/** Returns the new items array after adding `line` (summing identical lines, capped at limits.maxLineQty). */
export function addGuestLine(items, line) {
  const next = items.map((i) => ({ ...i }));
  const clean = normalizeItem(line);
  if (!clean) return next;
  const existing = next.find((i) => sameLine(i, clean));
  if (existing) existing.quantity = capQty(existing.quantity + clean.quantity);
  else next.push(clean);
  return next;
}
