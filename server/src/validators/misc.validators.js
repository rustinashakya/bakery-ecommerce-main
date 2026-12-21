import { z } from 'zod';
import {
  FULFILLMENT_TYPES,
  INSCRIPTION_HARD_MAX,
  MAX_CART_LINES,
  MAX_LINE_QTY,
  ORDER_NOTES_MAX,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '../config/business.js';
import { isRealDate } from '../utils/time.js';
import { addressSchema } from './auth.validators.js';
import { atLeastOne, atLeastOneMsg, DATE_RE, objectId, pagination, trueOnly } from './common.js';

// ---------- Categories ----------
export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(50),
  description: z.string().trim().max(300).default(''),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});
export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(50).optional(),
    description: z.string().trim().max(300).optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
  })
  .refine(atLeastOne, atLeastOneMsg);

// ---------- Cart ----------
const optionStr = z.string().trim().max(40).default('');
export const cartLineSchema = z.object({
  productId: objectId,
  variantId: objectId,
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(MAX_LINE_QTY, `Maximum ${MAX_LINE_QTY} per item`),
  flavor: optionStr,
  sponge: optionStr,
  frosting: optionStr,
  // Normalised per SPEC §17.5; hard cap here, settings.inscriptionMaxLength enforced in cart.service.
  inscription: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().max(INSCRIPTION_HARD_MAX, `Inscription must be at most ${INSCRIPTION_HARD_MAX} characters`))
    .refine((s) => !/[<>]/.test(s), 'Inscription must not contain < or >')
    .default(''),
});
export const fulfillmentQuery = z.object({ fulfillmentType: z.enum(FULFILLMENT_TYPES).default('delivery') });
export const itemParams = z.object({ itemId: objectId });
export const quantitySchema = z.object({ quantity: z.number().int().min(1).max(MAX_LINE_QTY) });
// v1.2 (§7.6/§9.1): missing/empty/whitespace → VALIDATION_ERROR "Enter a coupon code" (never reaches the DB).
const couponCode = z.preprocess(
  (v) => (v === undefined || v === null ? '' : v),
  z
    .string()
    .trim()
    .toUpperCase()
    .superRefine((v, ctx) => {
      if (!v) ctx.addIssue({ code: 'custom', message: 'Enter a coupon code' });
      else if (!/^[A-Z0-9]{3,20}$/.test(v)) ctx.addIssue({ code: 'custom', message: 'Invalid coupon code' });
    }),
);
export const couponCodeSchema = z.object({ code: couponCode });
export const mergeSchema = z.object({ items: z.array(cartLineSchema).max(MAX_CART_LINES) });
export const quoteSchema = z.object({
  items: z.array(cartLineSchema).max(MAX_CART_LINES).default([]),
  // Empty/whitespace = absent (v1.2). Unknown or malformed codes are reported in cart.couponError, never an error.
  couponCode: z.preprocess(
    (v) => (v === null || (typeof v === 'string' && v.trim() === '') ? undefined : v),
    z.string().trim().toUpperCase().max(40).optional(),
  ),
  fulfillmentType: z.enum(FULFILLMENT_TYPES).default('delivery'),
});

// ---------- Wishlist ----------
export const productIdParams = z.object({ productId: objectId });

// ---------- Coupons ----------
export const validateCouponSchema = z.object({ code: couponCode, subtotal: z.number().int().min(0).max(10000000).optional() });

const couponBase = {
  description: z.string().trim().max(140),
  type: z.enum(['percentage', 'flat']),
  value: z.number().int().min(1).max(100000),
  minOrderValue: z.number().int().min(0).max(10000000),
  maxDiscount: z.number().int().min(1).max(100000).nullable(),
  startsAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
  maxUses: z.number().int().min(1).nullable(),
  isActive: z.boolean(),
};

/** Cross-field coupon rules (shared by create and merged-update validation). */
export function couponRuleIssues(c, { checkFuture = true, now = new Date() } = {}) {
  const issues = [];
  if (c.type === 'percentage' && (c.value < 1 || c.value > 90)) issues.push({ field: 'value', message: 'Percentage must be between 1 and 90' });
  if (c.type === 'flat' && c.maxDiscount != null) issues.push({ field: 'maxDiscount', message: 'maxDiscount is only allowed for percentage coupons' });
  if (checkFuture && c.expiresAt && new Date(c.expiresAt) <= now) issues.push({ field: 'expiresAt', message: 'Expiry must be in the future' });
  if (c.expiresAt && c.startsAt && new Date(c.expiresAt) <= new Date(c.startsAt)) {
    issues.push({ field: 'expiresAt', message: 'Expiry must be after the start date' });
  }
  return issues;
}

export const createCouponSchema = z
  .object({
    code: couponCode,
    description: couponBase.description.default(''),
    type: couponBase.type,
    value: couponBase.value,
    minOrderValue: couponBase.minOrderValue.default(0),
    maxDiscount: couponBase.maxDiscount.optional().default(null),
    startsAt: couponBase.startsAt.optional(),
    expiresAt: couponBase.expiresAt,
    maxUses: couponBase.maxUses.optional().default(null),
    isActive: couponBase.isActive.default(true),
  })
  .superRefine((c, ctx) => {
    couponRuleIssues({ ...c, startsAt: c.startsAt || new Date() }).forEach((i) =>
      ctx.addIssue({ code: 'custom', path: [i.field], message: i.message }),
    );
  });

export const updateCouponSchema = z
  .object(Object.fromEntries(Object.entries(couponBase).map(([k, v]) => [k, v.optional()])))
  .refine(atLeastOne, atLeastOneMsg);

export const listCouponsQuery = z.object({
  ...pagination(50, 20),
  status: z.enum(['active', 'inactive', 'expired', 'all']).default('all'),
  search: z.string().trim().min(1).max(20).optional(),
});

// ---------- Orders ----------
const dateString = z.string().regex(DATE_RE, 'Date must be YYYY-MM-DD').refine(isRealDate, 'Invalid date');

export const slotsQuery = z.object({
  fulfillmentType: z.enum(FULFILLMENT_TYPES),
  from: dateString.optional(),
  days: z.coerce.number().int().min(1).max(15).default(15),
});

export const createOrderSchema = z
  .object({
    fulfillmentType: z.enum(FULFILLMENT_TYPES),
    scheduledDate: dateString,
    timeSlot: z.string().trim().max(20), // checked against current settings slots in order.service
    addressId: objectId.optional(),
    address: addressSchema.optional(),
    paymentMethod: z.enum(PAYMENT_METHODS),
    notes: z.string().trim().max(ORDER_NOTES_MAX).optional(),
  })
  .superRefine((o, ctx) => {
    if (o.fulfillmentType === 'delivery') {
      const n = (o.addressId ? 1 : 0) + (o.address ? 1 : 0);
      if (n !== 1) ctx.addIssue({ code: 'custom', path: ['addressId'], message: 'Provide either addressId or address for delivery' });
    }
  })
  .transform((o) => (o.fulfillmentType === 'pickup' ? { ...o, addressId: undefined, address: undefined } : o));

export const myOrdersQuery = z.object({ ...pagination(50, 10), status: z.enum(ORDER_STATUSES).optional() });
export const cancelOrderSchema = z.object({ reason: z.string().trim().max(200).default('') });

// ---------- Reviews ----------
export const reviewListQuery = z.object({
  ...pagination(20, 5),
  sort: z.enum(['newest', 'rating_desc', 'rating_asc']).default('newest'),
});
export const createReviewSchema = z.object({
  productId: objectId,
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(80).default(''),
  comment: z.string().trim().min(10).max(1000),
});
export const updateReviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    title: z.string().trim().max(80).optional(),
    comment: z.string().trim().min(10).max(1000).optional(),
  })
  .refine(atLeastOne, atLeastOneMsg);

// ---------- Payments ----------
export const orderIdBody = z.object({ orderId: objectId });
export const orderIdParams = z.object({ orderId: objectId });
export const khaltiVerifySchema = z.object({
  pidx: z.string().trim().regex(/^[A-Za-z0-9]{8,64}$/, 'Invalid pidx'),
  // Payer mobile from the return URL (display only; never used for trust decisions)
  mobile: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().regex(/^9\d{9}$/).optional()).catch(undefined),
});
export const stripeVerifySchema = z.object({
  sessionId: z.string().max(255).regex(/^cs_(test|live)_[A-Za-z0-9]+$/, 'Invalid session id'),
});
export const gatewayStatusQuery = z.object({
  refresh: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
export const verifySchema = z.object({
  data: z.string().min(1).max(4096).regex(/^[A-Za-z0-9+/=_-]+$/, 'Invalid payload'),
});

// ---------- Admin ----------
export const statsQuery = z.object({ range: z.enum(['7d', '30d']).default('7d') });
export const adminOrdersQuery = z.object({
  ...pagination(100, 20),
  status: z.enum(ORDER_STATUSES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  fulfillmentType: z.enum(FULFILLMENT_TYPES).optional(),
  dateField: z.enum(['scheduledDate', 'createdAt']).default('scheduledDate'),
  dateFrom: dateString.optional(),
  dateTo: dateString.optional(),
  hasInscription: trueOnly.optional(),
  search: z.string().trim().min(1).max(60).optional(),
  sort: z.enum(['newest', 'oldest', 'scheduled', 'total_desc']).default('newest'),
});
export const adminStatusSchema = z.object({ status: z.enum(ORDER_STATUSES), note: z.string().trim().max(300).default('') });
export const refundSchema = z.object({ note: z.string().trim().max(300).default('') });
export const customersQuery = z.object({
  ...pagination(100, 20),
  search: z.string().trim().min(1).max(60).optional(),
  sort: z.enum(['newest', 'total_spent', 'order_count']).default('newest'),
});
export const adminReviewsQuery = z.object({
  ...pagination(100, 20),
  product: objectId.optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  visibility: z.enum(['visible', 'hidden', 'all']).default('all'),
  search: z.string().trim().min(1).max(60).optional(),
});
export const visibilitySchema = z.object({ isHidden: z.boolean() });
