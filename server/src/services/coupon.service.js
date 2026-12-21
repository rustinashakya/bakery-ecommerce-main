import mongoose from 'mongoose';
import { buildPagination } from '../utils/response.js';
import { serializeCoupon } from '../utils/serializers.js';
import { couponRuleIssues } from '../validators/misc.validators.js';
import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';
import { escapeRegex, formatNPR } from '../utils/helpers.js';
import { computeCouponDiscount } from './pricing.service.js';

/**
 * Returns null if the coupon is usable for `subtotal`, else { status, code, message, details }.
 * Validation order per SPEC §12.6.
 */
export function getCouponError(coupon, subtotal, { code, now = new Date() } = {}) {
  const label = coupon?.code || code;
  if (!coupon) return { code: 'COUPON_NOT_FOUND', message: `Coupon ${label || ''} does not exist`.replace('  ', ' ') };
  if (!coupon.isActive) return { code: 'COUPON_INACTIVE', message: `Coupon ${label} is no longer active` };
  if (coupon.startsAt && now < new Date(coupon.startsAt)) return { code: 'COUPON_NOT_STARTED', message: `Coupon ${label} is not active yet` };
  if (new Date(coupon.expiresAt) <= now) return { code: 'COUPON_EXPIRED', message: `Coupon ${label} has expired` };
  if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) {
    return { code: 'COUPON_USAGE_LIMIT', message: `Coupon ${label} has reached its usage limit` };
  }
  if (subtotal < (coupon.minOrderValue || 0)) {
    return {
      code: 'COUPON_MIN_ORDER',
      message: `Add ${formatNPR(coupon.minOrderValue - subtotal)} more to use ${label}`,
      details: [{ field: 'code', message: `Minimum order ${formatNPR(coupon.minOrderValue)}`, minOrderValue: coupon.minOrderValue }],
    };
  }
  return null;
}

export const findCouponByCode = (code) => Coupon.findOne({ code: String(code || '').trim().toUpperCase() });

/** Loads + validates; throws 400 AppError with the coupon error code. Returns { coupon, discount }. */
export async function validateCouponOrThrow(code, subtotal) {
  const coupon = await findCouponByCode(code);
  const err = getCouponError(coupon, subtotal, { code: String(code || '').toUpperCase() });
  if (err) throw new AppError(400, err.code, err.message, err.details);
  return { coupon, discount: computeCouponDiscount(coupon, subtotal) };
}

/** Atomic usage increment respecting maxUses. Returns true on success. */
export async function incrementCouponUsage(couponId) {
  const res = await Coupon.findOneAndUpdate(
    { _id: couponId, $or: [{ maxUses: null }, { $expr: { $lt: ['$usedCount', '$maxUses'] } }] },
    { $inc: { usedCount: 1 } },
    { returnDocument: 'after' },
  );
  return !!res;
}

export async function releaseCouponUsage(couponId) {
  if (!couponId) return;
  await Coupon.updateOne({ _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
}

// ---------- Admin CRUD ----------

const couponNotFound = () => new AppError(404, 'COUPON_NOT_FOUND', 'Coupon not found');

export async function adminListCoupons(q, now = new Date()) {
  const filter = {};
  if (q.status === 'active') Object.assign(filter, { isActive: true, expiresAt: { $gt: now } });
  if (q.status === 'inactive') filter.isActive = false;
  if (q.status === 'expired') filter.expiresAt = { $lte: now };
  if (q.search) filter.code = { $regex: escapeRegex(q.search.toUpperCase()), $options: 'i' };
  const [rows, total] = await Promise.all([
    Coupon.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Coupon.countDocuments(filter),
  ]);
  return { data: rows.map(serializeCoupon), pagination: buildPagination(q.page, q.limit, total) };
}

export async function adminCreateCoupon(body) {
  if (await Coupon.exists({ code: body.code })) throw new AppError(409, 'COUPON_EXISTS', `Coupon ${body.code} already exists`);
  try {
    const coupon = await Coupon.create({ ...body, startsAt: body.startsAt || new Date() });
    return serializeCoupon(coupon);
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'COUPON_EXISTS', `Coupon ${body.code} already exists`);
    throw err;
  }
}

export async function adminUpdateCoupon(id, body) {
  if (!mongoose.isValidObjectId(id)) throw couponNotFound();
  const coupon = await Coupon.findById(id);
  if (!coupon) throw couponNotFound();
  const merged = { ...coupon.toObject(), ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
  const issues = couponRuleIssues(merged, { checkFuture: body.expiresAt !== undefined });
  if (merged.maxUses != null && merged.maxUses < coupon.usedCount) {
    issues.push({ field: 'maxUses', message: `maxUses cannot be below the current usage (${coupon.usedCount})` });
  }
  if (issues.length) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', issues);
  Object.entries(body).forEach(([k, v]) => { if (v !== undefined) coupon[k] = v; });
  await coupon.save();
  return serializeCoupon(coupon);
}

export async function adminDeleteCoupon(id) {
  if (!mongoose.isValidObjectId(id)) throw couponNotFound();
  const coupon = await Coupon.findById(id);
  if (!coupon) throw couponNotFound();
  if (coupon.usedCount > 0) throw new AppError(409, 'COUPON_IN_USE', 'This coupon has been used; deactivate it instead');
  await Coupon.deleteOne({ _id: coupon._id, usedCount: 0 });
}
