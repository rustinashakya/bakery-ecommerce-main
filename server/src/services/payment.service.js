import env from '../config/env.js';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import { incrementCouponUsage } from './coupon.service.js';
import { notify } from './email.service.js';
import { esewaService } from './esewa.service.js';
import { getOrderForUser } from './order.service.js';
import { getSettings } from './settings.service.js';
import { checkAvailability, decrementStock } from './stock.service.js';

const log = (...args) => {
  if (process.env.NODE_ENV !== 'test') console.log('[payment]', ...args); // never logs signatures/secrets
};

/** POST /payments/esewa/initiate — §12.4 */
export async function initiatePayment(user, orderId, now = new Date()) {
  const order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  if (order.paymentMethod !== 'eSewa') throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'This order is not an eSewa order');
  if (order.isPaid) throw new AppError(409, 'ORDER_ALREADY_PAID', 'This order is already paid');
  if (order.status !== 'Pending') throw new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid');
  if (!order.expiresAt || order.expiresAt <= now) throw new AppError(410, 'ORDER_EXPIRED', 'The payment window for this order has expired');
  if (!(await getSettings()).esewaEnabled) {
    throw new AppError(400, 'PAYMENT_METHOD_UNAVAILABLE', 'eSewa payments are currently unavailable');
  }
  const failures = await checkAvailability(order.items);
  if (failures.length) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', failures);

  const uuid = `${order.orderNumber}-${(order.esewa.attempts?.length || 0) + 1}`;
  const $set = { 'esewa.transactionUuid': uuid };
  if (order.paymentStatus === 'Failed') $set.paymentStatus = 'Pending';
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, isPaid: false, status: 'Pending', 'esewa.attempts.transactionUuid': { $ne: uuid } },
    { $set, $push: { 'esewa.attempts': { transactionUuid: uuid, createdAt: now } } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid. Please refresh.');
  log('initiate', String(updated._id), uuid);
  return esewaService.buildPaymentPayload(updated);
}

/**
 * Shared by eSewa, Khalti and Stripe (v1.3): atomic isPaid flip + winner-only side effects.
 * - `method`: 'eSewa' | 'Khalti' | 'Stripe' — the order's paymentMethod is set to it (a late payment on an
 *   order switched to COD flips it back, SPEC §17.7).
 * - `set`: gateway-specific fields to record (e.g. 'esewa.refId', 'khalti.transactionId').
 * - `ref`: reference shown in history notes.
 * Late payment on a cancelled/expired order → isPaid + Refund Due, no stock/coupon side effects.
 * Returns { order, alreadyProcessed, late }.
 */
export async function finalizeOnlinePayment(order, { method, set = {}, ref = null }, now = new Date()) {
  const common = { ...set, isPaid: true, paidAt: now, expiresAt: null, paymentMethod: method };
  const refText = ref || 'n/a';
  const wasSwitchedToCod = order.paymentMethod === 'COD';
  let won = await Order.findOneAndUpdate(
    { _id: order._id, isPaid: false, status: { $ne: 'Cancelled' } },
    { $set: { ...common, paymentStatus: 'Paid' } },
    { returnDocument: 'after' },
  );
  if (!won) {
    // Late payment for an auto-cancelled / cancelled order
    const late = await Order.findOneAndUpdate(
      { _id: order._id, isPaid: false, status: 'Cancelled' },
      {
        $set: { ...common, paymentStatus: 'Refund Due' },
        $push: { statusHistory: { status: 'Cancelled', at: now, by: null, byRole: 'system', note: `${method} payment received after expiry (ref ${refText}) — refund due` } },
      },
      { returnDocument: 'after' },
    );
    if (late) {
      log('late payment', method, String(late._id), refText);
      return { order: late, alreadyProcessed: false, late: true };
    }
    const current = await Order.findById(order._id);
    return { order: current, alreadyProcessed: true, late: false };
  }

  // Winner-only side effects. Stock / coupon are claimed via their flags first, so they are applied
  // exactly once even if the order was (or is being) switched to COD, which runs the same path.
  const notes = [
    wasSwitchedToCod
      ? `${method} payment verified after switch to Cash on Delivery (ref ${refText}) — payment method set back to ${method}`
      : `${method} payment verified (ref ${refText})`,
  ];
  const stockClaim = await Order.updateOne(
    { _id: won._id, stockDecremented: false, status: { $ne: 'Cancelled' } },
    { $set: { stockDecremented: true } },
  );
  if (stockClaim.modifiedCount) {
    const dec = await decrementStock(won.items);
    if (!dec.ok) {
      await Order.updateOne({ _id: won._id }, { $set: { stockDecremented: false, stockShortfall: true } });
      notes.push('Stock shortfall at payment — contact customer');
    }
  }
  if (won.coupon) {
    const couponClaim = await Order.updateOne({ _id: won._id, couponCounted: false }, { $set: { couponCounted: true } });
    if (couponClaim.modifiedCount) {
      const counted = await incrementCouponUsage(won.coupon); // failure ignored: customer already paid
      if (!counted) await Order.updateOne({ _id: won._id }, { $set: { couponCounted: false } });
    }
  }
  await Order.updateOne(
    { _id: won._id },
    { $push: { statusHistory: { $each: notes.map((note) => ({ status: won.status, at: now, by: null, byRole: 'system', note })) } } },
  );
  won = await Order.findById(won._id);
  log('paid', method, String(won._id), refText);
  if (wasSwitchedToCod) notify.orderStatusUpdate(won, { variant: 'paymentReceived', note: notes[0] });
  else notify.orderConfirmation(won);
  return { order: won, alreadyProcessed: false, late: false };
}

/** eSewa steps 10–11 (unchanged behaviour; delegates to the shared finalizer). */
export function finalizePaid(order, { transactionUuid, transactionCode = null, refId = null }, now = new Date()) {
  return finalizeOnlinePayment(
    order,
    {
      method: 'eSewa',
      set: {
        'esewa.transactionUuid': transactionUuid,
        'esewa.transactionCode': transactionCode,
        'esewa.refId': refId,
        'esewa.verifiedAt': now,
      },
      ref: refId,
    },
    now,
  );
}

export const lateError = () =>
  new AppError(409, 'ORDER_EXPIRED', 'Payment received after the order expired. A refund will be processed.');

/** POST /payments/esewa/verify — §12.5 */
export async function verifyPayment(data) {
  // 1–2 decode & shape
  const payload = esewaService.decodeResponse(data);
  // 3–4 signature & product code
  if (!esewaService.verifyResponseSignature(payload)) {
    throw new AppError(400, 'PAYMENT_SIGNATURE_INVALID', 'Payment response signature is invalid');
  }
  // 5 find order
  const uuid = payload.transaction_uuid;
  const order = await Order.findOne({ $or: [{ 'esewa.transactionUuid': uuid }, { 'esewa.attempts.transactionUuid': uuid }] });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  // 6 idempotency fast path
  if (order.isPaid) return { order, alreadyProcessed: true };
  // 7 status
  if (payload.status !== 'COMPLETE') {
    throw new AppError(402, 'PAYMENT_NOT_COMPLETE', 'Payment was not completed', [{ field: 'status', message: payload.status }]);
  }
  // 8 amount
  const paid = Number(String(payload.total_amount).replace(/,/g, ''));
  if (!Number.isFinite(paid) || Math.abs(paid - order.pricing.total) >= 0.01) {
    throw new AppError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match the order total');
  }
  // 9 server-side status check
  const status = await esewaService.checkEsewaStatus({
    productCode: payload.product_code,
    totalAmount: String(order.pricing.total),
    transactionUuid: uuid,
  });
  if (!status || status.status !== 'COMPLETE') {
    throw new AppError(402, 'PAYMENT_NOT_COMPLETE', 'Payment was not completed', [{ field: 'status', message: status?.status || 'UNKNOWN' }]);
  }
  // 10–11
  const result = await finalizePaid(order, { transactionUuid: uuid, transactionCode: payload.transaction_code, refId: status.ref_id ?? null });
  if (result.late) throw lateError();
  return result;
}

/**
 * POST /payments/esewa/failure — §12.6 (idempotent, never errors for state reasons).
 * Requires login; only the owner may call it (others get 404, like other owner checks).
 */
export async function recordFailure(user, orderId) {
  let order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  if (order.paymentMethod === 'eSewa' && !order.isPaid && order.paymentStatus === 'Pending') {
    order = (await Order.findOneAndUpdate(
      { _id: order._id, isPaid: false, paymentStatus: 'Pending' },
      { $set: { paymentStatus: 'Failed' } },
      { returnDocument: 'after' },
    )) || (await Order.findById(order._id));
  }
  const canPay =
    order.paymentMethod === 'eSewa' && !order.isPaid && order.status === 'Pending' && !!order.expiresAt && order.expiresAt > new Date();
  return { orderId: String(order._id), orderNumber: order.orderNumber, paymentStatus: order.paymentStatus, canPay, expiresAt: order.expiresAt };
}

/** POST /payments/esewa/status/:orderId — §12.7 reconciliation. */
export async function reconcilePayment(user, orderId) {
  const order = await getOrderForUser(user, orderId);
  // Orders switched to COD keep their eSewa refs and can still be reconciled (v1.2).
  if (order.paymentMethod !== 'eSewa' && !order.esewa?.transactionUuid) throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'This order is not an eSewa order');
  if (order.isPaid) return { esewaStatus: 'COMPLETE', alreadyProcessed: true, order };

  const uuids = [order.esewa.transactionUuid, ...[...(order.esewa.attempts || [])].reverse().map((a) => a.transactionUuid)]
    .filter(Boolean)
    .filter((u, i, arr) => arr.indexOf(u) === i);

  let status = null;
  let matchedUuid = null;
  for (const uuid of uuids) {
    // eslint-disable-next-line no-await-in-loop
    status = await esewaService.checkEsewaStatus({
      productCode: env.ESEWA_PRODUCT_CODE,
      totalAmount: String(order.pricing.total),
      transactionUuid: uuid,
    });
    matchedUuid = uuid;
    if (status?.status !== 'NOT_FOUND') break;
  }
  const esewaStatus = status?.status || 'NOT_FOUND';
  if (esewaStatus !== 'COMPLETE') return { esewaStatus, alreadyProcessed: false, order };

  const result = await finalizePaid(order, { transactionUuid: matchedUuid, transactionCode: null, refId: status.ref_id ?? null });
  if (result.late) throw lateError();
  return { esewaStatus, alreadyProcessed: result.alreadyProcessed, order: result.order };
}
