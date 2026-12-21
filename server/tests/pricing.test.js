import { describe, expect, test } from '@jest/globals';
import { computeCouponDiscount, computePricing } from '../src/services/pricing.service.js';
import { getCouponError } from '../src/services/coupon.service.js';

const L = (unitPrice, quantity) => ({ unitPrice, quantity });

describe('computePricing (SPEC §6)', () => {
  test('contract worked example: 1500 + 2×150, WELCOME10, delivery → 1981', () => {
    const p = computePricing({ lines: [L(1500, 1), L(150, 2)], coupon: { type: 'percentage', value: 10 }, fulfillmentType: 'delivery' });
    expect(p).toEqual({
      fulfillmentType: 'delivery', subtotal: 1800, discount: 180, taxableAmount: 1620, taxRate: 0.13, pricesIncludeTax: false, tax: 211,
      deliveryFee: 150, freeDeliveryThreshold: 2000, amountToFreeDelivery: 380, total: 1981,
    });
  });

  test('pickup: no delivery fee, amountToFreeDelivery 0', () => {
    const p = computePricing({ lines: [L(1500, 1), L(150, 2)], coupon: { type: 'percentage', value: 10 }, fulfillmentType: 'pickup' });
    expect(p).toMatchObject({ deliveryFee: 0, amountToFreeDelivery: 0, total: 1831 });
  });

  test('free delivery at taxableAmount >= 2000 (boundary)', () => {
    expect(computePricing({ lines: [L(2000, 1)] })).toMatchObject({ deliveryFee: 0, amountToFreeDelivery: 0, tax: 260, total: 2260 });
    expect(computePricing({ lines: [L(1999, 1)] })).toMatchObject({ deliveryFee: 150, amountToFreeDelivery: 1, total: 1999 + 260 + 150 });
  });

  test('free-delivery threshold is evaluated after discount', () => {
    const p = computePricing({ lines: [L(2100, 1)], coupon: { type: 'flat', value: 200 } });
    expect(p).toMatchObject({ taxableAmount: 1900, deliveryFee: 150 });
  });

  test('all money values are integers (rounding once per derived amount)', () => {
    const p = computePricing({ lines: [L(333, 3), L(17, 1)], coupon: { type: 'percentage', value: 15 } });
    for (const k of ['subtotal', 'discount', 'taxableAmount', 'tax', 'deliveryFee', 'total']) expect(Number.isInteger(p[k])).toBe(true);
    expect(p.total).toBe(p.taxableAmount + p.tax + p.deliveryFee);
  });

  test('empty cart → all zeros', () => {
    expect(computePricing({ lines: [] })).toMatchObject({ subtotal: 0, discount: 0, tax: 0, deliveryFee: 0, total: 0 });
  });
});

describe('computeCouponDiscount', () => {
  test('percentage rounds and respects maxDiscount', () => {
    expect(computeCouponDiscount({ type: 'percentage', value: 10 }, 1805)).toBe(181); // 180.5 → 181
    expect(computeCouponDiscount({ type: 'percentage', value: 50, maxDiscount: 300 }, 1000)).toBe(300);
  });
  test('flat never exceeds subtotal', () => {
    expect(computeCouponDiscount({ type: 'flat', value: 200 }, 150)).toBe(150);
  });
  test('below minOrderValue → 0', () => {
    expect(computeCouponDiscount({ type: 'flat', value: 200, minOrderValue: 1500 }, 1499)).toBe(0);
    expect(computeCouponDiscount({ type: 'flat', value: 200, minOrderValue: 1500 }, 1500)).toBe(200);
  });
});

describe('getCouponError validation order (SPEC §12.6)', () => {
  const now = new Date('2026-12-16T09:00:00Z');
  const ok = { code: 'SWEET200', type: 'flat', value: 200, isActive: true, startsAt: new Date('2026-12-01'), expiresAt: new Date('2027-01-01'), maxUses: 10, usedCount: 0, minOrderValue: 1500 };
  test.each([
    ['not found', null, 'COUPON_NOT_FOUND'],
    ['inactive (wins over expired)', { ...ok, isActive: false, expiresAt: new Date('2020-01-01') }, 'COUPON_INACTIVE'],
    ['not started', { ...ok, startsAt: new Date('2026-12-20') }, 'COUPON_NOT_STARTED'],
    ['expired', { ...ok, expiresAt: new Date('2026-12-16T08:59:59Z') }, 'COUPON_EXPIRED'],
    ['exhausted', { ...ok, usedCount: 10 }, 'COUPON_USAGE_LIMIT'],
    ['min order', ok, 'COUPON_MIN_ORDER'],
  ])('%s → %s', (_n, coupon, code) => {
    expect(getCouponError(coupon, 1200, { code: 'SWEET200', now }).code).toBe(code);
  });
  test('min-order message tells how much more is needed', () => {
    expect(getCouponError(ok, 1200, { now }).message).toBe('Add Rs. 300 more to use SWEET200');
  });
  test('valid → null', () => {
    expect(getCouponError(ok, 1500, { now })).toBeNull();
  });
});
