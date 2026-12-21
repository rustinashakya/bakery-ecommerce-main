import mongoose from 'mongoose';
import { MAX_CART_LINES, MAX_LINE_QTY } from '../config/business.js';
import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import { serializeCouponPublic } from '../utils/serializers.js';
import { findCouponByCode, getCouponError, validateCouponOrThrow } from './coupon.service.js';
import { computePricing } from './pricing.service.js';
import { getSettings } from './settings.service.js';

const OPTION_FIELDS = [
  ['flavor', 'flavors'],
  ['sponge', 'sponges'],
  ['frosting', 'frostings'],
];

export const normalizeLine = (input) => ({
  productId: String(input.productId ?? input.product?._id ?? input.product),
  variantId: String(input.variantId),
  quantity: input.quantity,
  flavor: (input.flavor ?? '').trim(),
  sponge: (input.sponge ?? '').trim(),
  frosting: (input.frosting ?? '').trim(),
  inscription: normalizeInscription(input.inscription),
});

/** SPEC §17.5: trim + collapse internal whitespace; case-sensitive (exact text is piped on the cake). */
export const normalizeInscription = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const normOpt = (v) => String(v ?? '').trim();

/** Line identity — productId|variantId|flavor|sponge|frosting|normalizedInscription (SPEC §17.5). */
export const lineKey = (l) =>
  [
    String(l.productId ?? l.product),
    String(l.variantId),
    normOpt(l.flavor),
    normOpt(l.sponge),
    normOpt(l.frosting),
    normalizeInscription(l.inscription),
  ].join('|');

// Archived products (SPEC §17.6) and products in inactive categories are unavailable everywhere.
export const isAvailable = (p) =>
  !!p && p.isActive && !p.isArchived && (!p.category || p.category.isActive !== false);

/** Load products (lean, category populated) into a Map keyed by id string. */
export async function loadProducts(ids) {
  const valid = [...new Set(ids.map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (!valid.length) return new Map();
  const products = await Product.find({ _id: { $in: valid } })
    .populate('category', 'name slug isActive')
    .lean();
  return new Map(products.map((p) => [String(p._id), p]));
}

/**
 * Semantic checks for a cart line, excluding stock (API_CONTRACT §7 order).
 * Returns null when valid, else { status, code, message, details, reason }.
 */
export function checkLineSemantics(product, line, settings) {
  if (!isAvailable(product)) {
    return { status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Product not found or unavailable', reason: 'PRODUCT_UNAVAILABLE' };
  }
  const variant = product.variants.find((v) => String(v._id) === String(line.variantId));
  if (!variant) {
    return { status: 400, code: 'VARIANT_NOT_FOUND', message: 'Selected size/variant is not available', reason: 'VARIANT_UNAVAILABLE' };
  }
  for (const [field, listKey] of OPTION_FIELDS) {
    const list = product[listKey] || [];
    const value = line[field] || '';
    if (list.length && !value) {
      return { status: 400, code: 'INVALID_OPTION', message: `Please choose a ${field}`, details: [{ field, message: `Choose one of: ${list.join(', ')}` }], reason: 'INVALID_OPTION' };
    }
    if (list.length && !list.includes(value)) {
      return { status: 400, code: 'INVALID_OPTION', message: `Invalid ${field}`, details: [{ field, message: `Choose one of: ${list.join(', ')}` }], reason: 'INVALID_OPTION' };
    }
    if (!list.length && value) {
      return { status: 400, code: 'INVALID_OPTION', message: `This product has no ${field} options`, details: [{ field, message: `${field} is not applicable` }], reason: 'INVALID_OPTION' };
    }
  }
  if (line.inscription && !product.allowsInscription) {
    return { status: 400, code: 'INSCRIPTION_NOT_ALLOWED', message: 'This product does not accept an inscription', details: [{ field: 'inscription', message: 'Inscription not allowed' }], reason: 'INSCRIPTION_NOT_ALLOWED' };
  }
  const max = settings?.inscriptionMaxLength;
  if (line.inscription && max && line.inscription.length > max) {
    return { status: 400, code: 'VALIDATION_ERROR', message: 'Invalid request data', details: [{ field: 'inscription', message: `Inscription can be at most ${max} characters` }], reason: 'INVALID_OPTION' };
  }
  return null;
}

const throwCheck = (c) => {
  throw new AppError(c.status, c.code, c.message, c.details);
};

/** Formats lines + pricing into the PricedCart shape (§2.6). */
function formatPricedCart({ cartId, lines, coupon, couponError, removedItems, fulfillmentType, settings, quote = false }) {
  const pricing = computePricing({
    lines: lines.map((l) => ({ unitPrice: l.variant.price, quantity: l.quantity })),
    coupon,
    fulfillmentType,
    settings,
  });
  const maxLead = lines.reduce((m, l) => Math.max(m, l.product.leadTimeHours || 0), 0);
  return {
    _id: cartId ? String(cartId) : null,
    items: lines.map((l) => ({
      _id: quote ? null : String(l._id),
      ...(quote ? { index: l.index } : {}),
      product: {
        _id: String(l.product._id),
        name: l.product.name,
        slug: l.product.slug,
        primaryImage: l.product.images?.[0]?.url ?? null,
        stock: l.product.stock,
        leadTimeHours: l.product.leadTimeHours,
        allowsInscription: !!l.product.allowsInscription,
      },
      variantId: String(l.variant._id),
      variantLabel: l.variant.label,
      flavor: l.flavor || '',
      sponge: l.sponge || '',
      frosting: l.frosting || '',
      inscription: l.inscription || '',
      unitPrice: l.variant.price,
      quantity: l.quantity,
      lineTotal: l.variant.price * l.quantity,
    })),
    itemCount: lines.reduce((s, l) => s + l.quantity, 0),
    coupon: coupon ? serializeCouponPublic(coupon) : null,
    couponError: couponError || null,
    removedItems: removedItems || [],
    leadTimeHours: lines.length ? Math.max(settings.minPrepHours, maxLead) : 0,
    pricing,
  };
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const isVersionError = (err) => err instanceof mongoose.Error.VersionError || err?.name === 'VersionError';
// 11000: two first-time requests racing on the upsert of the unique { user } index.
const isRetryableCartError = (err) => isVersionError(err) || err?.code === 11000;

export async function getOrCreateCart(userId) {
  return Cart.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, items: [], couponCode: null, __v: 0 } },
    { upsert: true, returnDocument: 'after' },
  );
}

/**
 * Re-price a persisted cart from the DB. Removes unavailable lines and invalid coupons
 * (persisting the cleanup). Returns { cart: PricedCart, lines, coupon }.
 */
export async function priceCart(cart, { fulfillmentType = 'delivery', settings } = {}) {
  const cfg = settings || (await getSettings());
  const products = await loadProducts(cart.items.map((i) => i.product));
  const removedItems = [];
  const lines = [];
  const keep = [];
  for (const item of cart.items) {
    const product = products.get(String(item.product));
    if (!isAvailable(product)) {
      removedItems.push({ productId: String(item.product), name: product?.name || 'Unavailable product', reason: 'PRODUCT_UNAVAILABLE' });
      continue;
    }
    const variant = product.variants.find((v) => String(v._id) === String(item.variantId));
    if (!variant) {
      removedItems.push({ productId: String(item.product), name: product.name, reason: 'VARIANT_UNAVAILABLE' });
      continue;
    }
    keep.push(item);
    lines.push({
      _id: item._id,
      product,
      variant,
      quantity: item.quantity,
      flavor: item.flavor,
      sponge: item.sponge,
      frosting: item.frosting,
      inscription: item.inscription,
    });
  }
  let changed = false;
  if (removedItems.length) {
    cart.items = keep;
    changed = true;
  }

  const subtotal = lines.reduce((s, l) => s + l.variant.price * l.quantity, 0);
  let coupon = null;
  let couponError = null;
  if (cart.couponCode) {
    if (!lines.length) {
      cart.couponCode = null;
      changed = true;
    } else {
      const found = await findCouponByCode(cart.couponCode);
      const err = getCouponError(found, subtotal, { code: cart.couponCode });
      if (err) {
        couponError = { code: err.code, message: err.message };
        cart.couponCode = null;
        changed = true;
      } else {
        coupon = found;
      }
    }
  }
  if (changed) {
    // Cleanup is best-effort: if another request changed the cart meanwhile, the next read redoes it.
    try {
      await cart.save();
    } catch (err) {
      if (!isVersionError(err)) throw err;
    }
  }

  return {
    cart: formatPricedCart({ cartId: cart._id, lines, coupon, couponError, removedItems, fulfillmentType, settings: cfg }),
    lines,
    coupon,
    removedItems,
  };
}

export async function getCart(userId, fulfillmentType = 'delivery') {
  const cart = await getOrCreateCart(userId);
  return (await priceCart(cart, { fulfillmentType })).cart;
}

function productQtyInCart(cart, productId, excludeItemId) {
  return cart.items
    .filter((i) => String(i.product) === String(productId) && String(i._id) !== String(excludeItemId))
    .reduce((s, i) => s + i.quantity, 0);
}

function assertStock(product, otherQty, newQty) {
  if (otherQty + newQty > product.stock) {
    const available = Math.max(0, product.stock - otherQty);
    throw new AppError(409, 'INSUFFICIENT_STOCK', available ? `Only ${available} left today` : 'Sold out today', [
      { field: 'quantity', message: `Only ${available} left today`, available },
    ]);
  }
}

/**
 * Concurrency-safe cart mutation. Cart uses optimisticConcurrency, so a save based on a
 * stale read throws VersionError; we re-read the cart and re-run `mutate` (up to 8 attempts).
 * `mutate(cart)` must only change the in-memory doc (validation errors are thrown as AppError and
 * are not retried). Returns { cart, result } after a successful save.
 */
export async function withCart(userId, mutate) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const cart = await getOrCreateCart(userId);
      // eslint-disable-next-line no-await-in-loop
      const result = await mutate(cart);
      // eslint-disable-next-line no-await-in-loop
      await cart.save();
      return { cart, result };
    } catch (err) {
      if (!isRetryableCartError(err) || attempt >= 7) throw err;
      // eslint-disable-next-line no-await-in-loop
      await sleep(5 + Math.floor(Math.random() * 15 * (attempt + 1)));
    }
  }
}

export async function addItem(userId, input) {
  const line = normalizeLine(input);
  const settings = await getSettings();
  const products = await loadProducts([line.productId]);
  const product = products.get(line.productId);
  const check = checkLineSemantics(product, line, settings);
  if (check) throwCheck(check);
  const key = lineKey(line);

  const { cart } = await withCart(userId, (cart) => {
    const existing = cart.items.find((i) => lineKey(i) === key);
    const newQty = (existing ? existing.quantity : 0) + line.quantity;
    if (newQty > MAX_LINE_QTY) {
      throw new AppError(400, 'MAX_QUANTITY_EXCEEDED', `Maximum ${MAX_LINE_QTY} per item`, [
        { field: 'quantity', message: `Maximum ${MAX_LINE_QTY} per line` },
      ]);
    }
    if (!existing && cart.items.length >= MAX_CART_LINES) {
      throw new AppError(400, 'CART_LINE_LIMIT', `Your cart can hold at most ${MAX_CART_LINES} different items`);
    }
    assertStock(product, productQtyInCart(cart, line.productId, existing?._id), newQty);
    if (existing) existing.quantity = newQty;
    else {
      cart.items.push({
        product: line.productId,
        variantId: line.variantId,
        quantity: line.quantity,
        flavor: line.flavor,
        sponge: line.sponge,
        frosting: line.frosting,
        inscription: line.inscription,
      });
    }
  });
  return (await priceCart(cart)).cart;
}

export async function updateItem(userId, itemId, quantity) {
  const { cart } = await withCart(userId, async (cart) => {
    const item = cart.items.id(itemId);
    if (!item) throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found');
    const products = await loadProducts([item.product]);
    const product = products.get(String(item.product));
    if (isAvailable(product)) assertStock(product, productQtyInCart(cart, item.product, item._id), quantity);
    item.quantity = quantity;
  });
  return (await priceCart(cart)).cart;
}

export async function removeItem(userId, itemId) {
  const { cart } = await withCart(userId, (cart) => {
    const item = cart.items.id(itemId);
    if (!item) throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found');
    item.deleteOne();
  });
  return (await priceCart(cart)).cart;
}

export async function clearCart(userId) {
  const { cart } = await withCart(userId, (cart) => {
    cart.items = [];
    cart.couponCode = null;
  });
  return (await priceCart(cart)).cart;
}

export async function applyCoupon(userId, code) {
  const { cart, result: coupon } = await withCart(userId, async (cart) => {
    const subtotal = await cartSubtotal(cart);
    if (subtotal === null) throw new AppError(400, 'EMPTY_CART', 'Your cart is empty');
    const { coupon: found } = await validateCouponOrThrow(code, subtotal);
    cart.couponCode = found.code;
    return found;
  });
  return { cart: (await priceCart(cart)).cart, coupon };
}

/** Subtotal of the cart's currently-available lines (null when there are none). Read-only. */
async function cartSubtotal(cart) {
  const products = await loadProducts(cart.items.map((i) => i.product));
  let subtotal = 0;
  let count = 0;
  for (const item of cart.items) {
    const p = products.get(String(item.product));
    const v = isAvailable(p) && p.variants.find((x) => String(x._id) === String(item.variantId));
    if (v) {
      subtotal += v.price * item.quantity;
      count += 1;
    }
  }
  return count ? subtotal : null;
}

export async function removeCoupon(userId) {
  const { cart } = await withCart(userId, (cart) => {
    cart.couponCode = null;
  });
  return (await priceCart(cart)).cart;
}

/** Guest-cart merge — API_CONTRACT §7.8. Never fails on individual items. */
export async function mergeCart(userId, items) {
  const inputs = items.map(normalizeLine);
  const settings = await getSettings();
  const { cart, result: mergeReport } = await withCart(userId, async (cart) => {
    const products = await loadProducts([...inputs.map((i) => i.productId), ...cart.items.map((i) => i.product)]);
    const skipped = [];
    const touched = new Map(); // itemId -> { orig, requested }
    let mergedCount = 0;

    inputs.forEach((line, index) => {
      const product = products.get(line.productId);
      const check = checkLineSemantics(product, line, settings);
      if (check) {
        skipped.push({ index, productId: line.productId, name: product?.name ?? null, reason: check.reason });
        return;
      }
      const key = lineKey(line);
      const existing = cart.items.find((i) => lineKey(i) === key);
      if (existing) {
        const id = String(existing._id);
        if (!touched.has(id)) touched.set(id, { orig: existing.quantity, requested: existing.quantity });
        existing.quantity += line.quantity;
        touched.get(id).requested += line.quantity;
      } else {
        if (cart.items.length >= MAX_CART_LINES) {
          skipped.push({ index, productId: line.productId, name: product?.name ?? null, reason: 'CART_LINE_LIMIT' });
          return;
        }
        cart.items.push({
          product: line.productId,
          variantId: line.variantId,
          quantity: line.quantity,
          flavor: line.flavor,
          sponge: line.sponge,
          frosting: line.frosting,
          inscription: line.inscription,
        });
        const added = cart.items[cart.items.length - 1];
        touched.set(String(added._id), { orig: 0, requested: line.quantity });
      }
      mergedCount += 1;
    });

    // Cap at MAX_LINE_QTY
    for (const item of cart.items) {
      if (touched.has(String(item._id)) && item.quantity > MAX_LINE_QTY) item.quantity = MAX_LINE_QTY;
    }

    // Per-product stock: reduce merged/new lines, last first
    const outOfStock = new Set();
    const productIds = [...new Set(cart.items.filter((i) => touched.has(String(i._id))).map((i) => String(i.product)))];
    for (const pid of productIds) {
      const product = products.get(pid);
      const stock = product ? product.stock : 0;
      const lines = cart.items.filter((i) => String(i.product) === pid);
      let excess = lines.reduce((s, i) => s + i.quantity, 0) - stock;
      if (excess <= 0) continue;
      for (const item of [...lines].reverse()) {
        const t = touched.get(String(item._id));
        if (!t || excess <= 0) continue;
        const cut = Math.min(item.quantity - t.orig, excess);
        if (cut > 0) {
          item.quantity -= cut;
          excess -= cut;
          outOfStock.add(String(item._id));
        }
      }
    }

    const adjusted = [];
    for (const item of cart.items) {
      const t = touched.get(String(item._id));
      if (t && item.quantity < t.requested) {
        adjusted.push({
          productId: String(item.product),
          requested: t.requested,
          granted: item.quantity,
          reason: outOfStock.has(String(item._id)) ? 'OUT_OF_STOCK' : 'MAX_QUANTITY_EXCEEDED',
        });
      }
    }
    cart.items = cart.items.filter((i) => i.quantity > 0);
    return { mergedCount, skipped, adjusted };
  });
  const { cart: priced } = await priceCart(cart);
  return { cart: priced, mergeReport };
}

/** Public guest quote — §7.9. Nothing persisted. */
export async function quoteCart({ items = [], couponCode, fulfillmentType = 'delivery' }) {
  const inputs = items.map(normalizeLine);
  const settings = await getSettings();
  const products = await loadProducts(inputs.map((i) => i.productId));
  const skipped = [];
  const lines = [];
  inputs.forEach((line, index) => {
    const product = products.get(line.productId);
    const check = checkLineSemantics(product, line, settings);
    if (check) {
      skipped.push({ index, productId: line.productId, name: product?.name ?? null, reason: check.reason });
      return;
    }
    if (product.stock === 0) {
      skipped.push({ index, productId: line.productId, name: product.name, reason: 'OUT_OF_STOCK' });
      return;
    }
    // SPEC §17.5: identical line keys merge (first index kept), capped at MAX_LINE_QTY.
    const key = lineKey(line);
    const existing = lines.find((l) => l.key === key);
    if (existing) {
      existing.quantity = Math.min(MAX_LINE_QTY, existing.quantity + line.quantity);
      return;
    }
    const variant = product.variants.find((v) => String(v._id) === line.variantId);
    lines.push({ index, key, product, variant, ...line, quantity: Math.min(MAX_LINE_QTY, line.quantity) });
  });
  let coupon = null;
  let couponError = null;
  const code = typeof couponCode === 'string' ? couponCode.trim() : '';
  if (code && lines.length) {
    const subtotal = lines.reduce((s, l) => s + l.variant.price * l.quantity, 0);
    const found = await findCouponByCode(code);
    const err = getCouponError(found, subtotal, { code: code.toUpperCase() });
    if (err) couponError = { code: err.code, message: err.message };
    else coupon = found;
  }
  return {
    cart: formatPricedCart({ cartId: null, lines, coupon, couponError, removedItems: [], fulfillmentType, settings, quote: true }),
    skipped,
  };
}

/** Reorder — §10.6: add still-valid order lines to the user's cart. */
export async function reorderIntoCart(userId, order) {
  const orderItems = order.items.map((raw) => (typeof raw.toObject === 'function' ? raw.toObject() : raw));
  const settings = await getSettings();
  const { cart, result } = await withCart(userId, async (cart) => {
    const products = await loadProducts([...orderItems.map((i) => i.product), ...cart.items.map((i) => i.product)]);
    const skipped = [];
    let added = 0;
    for (const it of orderItems) {
      const line = normalizeLine({ ...it, productId: String(it.product), variantId: String(it.variantId) });
      const product = products.get(line.productId);
      const check = checkLineSemantics(product, line, settings);
      if (check) {
        skipped.push({ name: it.name, reason: check.reason === 'INSCRIPTION_NOT_ALLOWED' ? 'INVALID_OPTION' : check.reason });
        continue;
      }
      const key = lineKey(line);
      const existing = cart.items.find((i) => lineKey(i) === key);
      const newQty = Math.min(MAX_LINE_QTY, (existing ? existing.quantity : 0) + line.quantity);
      const otherQty = productQtyInCart(cart, line.productId, existing?._id);
      if (otherQty + newQty > product.stock || (existing && newQty === existing.quantity)) {
        skipped.push({ name: it.name, reason: 'OUT_OF_STOCK' });
        continue;
      }
      if (!existing && cart.items.length >= MAX_CART_LINES) {
        skipped.push({ name: it.name, reason: 'CART_LINE_LIMIT' });
        continue;
      }
      if (existing) existing.quantity = newQty;
      else {
        cart.items.push({
          product: line.productId,
          variantId: line.variantId,
          quantity: newQty,
          flavor: line.flavor,
          sponge: line.sponge,
          frosting: line.frosting,
          inscription: line.inscription,
        });
      }
      added += 1;
    }
    return { skipped, added };
  });
  const { cart: priced } = await priceCart(cart);
  return { cart: priced, skipped: result.skipped, added: result.added };
}
