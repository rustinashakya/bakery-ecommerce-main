import { settingsDefaults } from '../config/settingsDefaults.js';

/**
 * Coupon discount on a subtotal (SPEC §6). Returns 0 if subtotal < minOrderValue.
 * @param {{type:'percentage'|'flat', value:number, maxDiscount?:number|null, minOrderValue?:number}|null} coupon
 */
export function computeCouponDiscount(coupon, subtotal) {
  if (!coupon || subtotal <= 0) return 0;
  if (subtotal < (coupon.minOrderValue || 0)) return 0;
  let discount = 0;
  if (coupon.type === 'percentage') {
    discount = Math.round((subtotal * coupon.value) / 100);
    if (coupon.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
  } else if (coupon.type === 'flat') {
    discount = Math.min(coupon.value, subtotal);
  }
  return Math.max(0, Math.min(discount, subtotal));
}

/** Pricing-relevant subset of the settings, with defaults for anything missing. */
export function pricingSettings(settings) {
  const s = settings || {};
  const pick = (k) => (s[k] === undefined ? settingsDefaults[k] : s[k]);
  return {
    taxRate: pick('taxRate'),
    pricesIncludeTax: Boolean(pick('pricesIncludeTax')),
    deliveryFee: pick('deliveryFee'),
    freeDeliveryThreshold: pick('freeDeliveryThreshold'), // null = never free
  };
}

/**
 * Pure pricing function — SPEC §17.3 (replaces the §6 constants). No I/O. Integer NPR.
 * taxableAmount (= subtotal − discount) is the single basis for free delivery and the delivery minimum.
 * @param {{ lines: Array<{unitPrice:number, quantity:number}>, coupon?: object|null,
 *           fulfillmentType?: 'delivery'|'pickup', settings?: object }} input
 */
export function computePricing({ lines = [], coupon = null, fulfillmentType = 'delivery', settings } = {}) {
  const { taxRate, pricesIncludeTax, deliveryFee: fee, freeDeliveryThreshold } = pricingSettings(settings);
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  if (subtotal === 0) {
    return {
      fulfillmentType,
      subtotal: 0,
      discount: 0,
      taxableAmount: 0,
      taxRate,
      pricesIncludeTax,
      tax: 0,
      deliveryFee: 0,
      freeDeliveryThreshold,
      amountToFreeDelivery: 0,
      total: 0,
    };
  }
  const discount = computeCouponDiscount(coupon, subtotal);
  const taxableAmount = subtotal - discount;
  const tax = pricesIncludeTax
    ? Math.round((taxableAmount * taxRate) / (1 + taxRate))
    : Math.round(taxableAmount * taxRate);
  const goodsTotal = pricesIncludeTax ? taxableAmount : taxableAmount + tax;
  const isDelivery = fulfillmentType === 'delivery';
  const hasThreshold = freeDeliveryThreshold !== null && freeDeliveryThreshold !== undefined;
  const deliveryFee = isDelivery ? (hasThreshold && taxableAmount >= freeDeliveryThreshold ? 0 : fee) : 0;
  const amountToFreeDelivery = isDelivery && hasThreshold ? Math.max(0, freeDeliveryThreshold - taxableAmount) : 0;
  return {
    fulfillmentType,
    subtotal,
    discount,
    taxableAmount,
    taxRate,
    pricesIncludeTax,
    tax,
    deliveryFee,
    freeDeliveryThreshold: hasThreshold ? freeDeliveryThreshold : null,
    amountToFreeDelivery,
    total: goodsTotal + deliveryFee,
  };
}

/** eSewa amount fields for an order pricing snapshot (SPEC §17.3 mapping). */
export function esewaAmounts(pricing) {
  const taxable = pricing.taxableAmount ?? pricing.subtotal - (pricing.discount || 0);
  const amount = pricing.pricesIncludeTax ? taxable - pricing.tax : taxable;
  return { amount, taxAmount: pricing.tax, deliveryCharge: pricing.deliveryFee, serviceCharge: 0, total: pricing.total };
}

export default { computePricing, computeCouponDiscount, esewaAmounts, pricingSettings };
