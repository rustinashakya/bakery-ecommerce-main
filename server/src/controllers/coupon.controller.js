import * as cartService from '../services/cart.service.js';
import * as couponService from '../services/coupon.service.js';
import { sendSuccess } from '../utils/response.js';
import { serializeCouponPublic } from '../utils/serializers.js';

export async function validate(req, res) {
  let { subtotal } = req.body;
  if (subtotal === undefined) subtotal = (await cartService.getCart(req.user._id)).pricing.subtotal;
  const { coupon, discount } = await couponService.validateCouponOrThrow(req.body.code, subtotal);
  sendSuccess(res, { data: { valid: true, coupon: serializeCouponPublic(coupon), discount } });
}

export async function list(req, res) {
  const { data, pagination } = await couponService.adminListCoupons(req.validatedQuery);
  sendSuccess(res, { data, meta: { pagination } });
}

export async function create(req, res) {
  const coupon = await couponService.adminCreateCoupon(req.body);
  sendSuccess(res, { status: 201, message: 'Coupon created', data: { coupon } });
}

export async function update(req, res) {
  const coupon = await couponService.adminUpdateCoupon(req.validatedParams.id, req.body);
  sendSuccess(res, { message: 'Coupon updated', data: { coupon } });
}

export async function remove(req, res) {
  await couponService.adminDeleteCoupon(req.validatedParams.id);
  sendSuccess(res, { message: 'Coupon deleted', data: null });
}
