/* eslint-disable no-console */
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import { khaltiService } from './khalti.service.js';
import { getOrderForUser } from './order.service.js';
import { finalizeOnlinePayment, lateError } from './payment.service.js';
import { getSettings } from './settings.service.js';
import { checkAvailability } from './stock.service.js';

// Khalti KPG-2 payment flow (v1.3). Shares the finalizer, expiry, switch-to-COD and Refund Due
// paths with eSewa; only the gateway calls differ.

const log = (...args) => {
  if (process.env.NODE_ENV !== 'test') console.log('[khalti]', ...args); // never logs the secret key
};

const canPayOrder = (o, now = new Date()) =>
  o.paymentMethod === 'Khalti' && !o.isPaid && o.status === 'Pending' && !!o.expiresAt && new Date(o.expiresAt) > now;

const paymentPayload = (order) => ({
  method: 'Khalti',
  paymentUrl: order.khalti?.paymentUrl || null,
  pidx: order.khalti?.pidx || null,
  expiresAt: order.expiresAt,
});

/**
 * Create a new Khalti attempt for an unpaid Khalti order: calls initiate, then records
 * { pidx, paymentUrl, attempt, attempts[] } atomically. Throws 502 PAYMENT_GATEWAY_UNAVAILABLE
 * when Khalti can't be reached / rejects the request; 409 ORDER_NOT_PAYABLE on a lost race.
 * Returns { order, payment }.
 */
export async function startKhaltiAttempt(order, now = new Date()) {
  const attempt = (order.khalti?.attempts?.length || 0) + 1;
  const purchaseOrderId = `${order.orderNumber}-K${attempt}`;
  const result = await khaltiService.initiate(khaltiService.buildInitiateBody(order, { purchaseOrderId }));
  const updated = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentMethod: 'Khalti',
      isPaid: false,
      status: 'Pending',
      'khalti.attempts.purchaseOrderId': { $ne: purchaseOrderId },
    },
    {
      $set: {
        'khalti.pidx': result.pidx,
        'khalti.paymentUrl': result.paymentUrl,
        'khalti.expiresAt': result.expiresAt,
        'khalti.attempt': attempt,
        'khalti.lookupStatus': 'Initiated',
        ...(order.paymentStatus === 'Failed' ? { paymentStatus: 'Pending' } : {}),
      },
      $push: { 'khalti.attempts': { pidx: result.pidx, purchaseOrderId, createdAt: now } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid. Please refresh.');
  log('initiate', String(updated._id), purchaseOrderId, result.pidx);
  return { order: updated, payment: paymentPayload(updated) };
}

/**
 * First attempt right after order placement (contract §10.2, Khalti). Never loses the order:
 * a gateway failure returns paymentUrl null + error so the client can retry or switch to COD.
 */
export async function startFirstKhaltiAttempt(order, now = new Date()) {
  try {
    return await startKhaltiAttempt(order, now);
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PAYMENT_GATEWAY_UNAVAILABLE';
    const message = err instanceof AppError ? err.message : "We couldn't reach Khalti right now. Please try again.";
    if (!(err instanceof AppError)) console.error('[khalti] first attempt failed:', err?.message || err);
    const fresh = (await Order.findById(order._id)) || order;
    return {
      order: fresh,
      payment: { method: 'Khalti', paymentUrl: null, pidx: null, expiresAt: fresh.expiresAt, error: { code, message } },
    };
  }
}

/** POST /payments/khalti/initiate — retry attempt (errors mirror eSewa initiate). */
export async function initiateKhaltiPayment(user, orderId, now = new Date()) {
  const order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  if (order.paymentMethod !== 'Khalti') throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'This order is not a Khalti order');
  if (order.isPaid) throw new AppError(409, 'ORDER_ALREADY_PAID', 'This order is already paid');
  if (order.status !== 'Pending') throw new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid');
  if (!order.expiresAt || order.expiresAt <= now) throw new AppError(410, 'ORDER_EXPIRED', 'The payment window for this order has expired');
  if (!(await getSettings()).khaltiEnabled) {
    throw new AppError(400, 'PAYMENT_METHOD_UNAVAILABLE', 'Khalti payments are currently unavailable');
  }
  const failures = await checkAvailability(order.items);
  if (failures.length) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', failures);
  return (await startKhaltiAttempt(order, now)).payment;
}

const MOBILE_RE = /^9\d{9}$/;

/**
 * POST /payments/khalti/verify { pidx } — no auth: the server-side lookup with our secret is the proof.
 * Returns { httpStatus, alreadyProcessed?, khaltiStatus?, order } or throws AppError.
 */
export async function verifyKhaltiPayment({ pidx, mobile } = {}, now = new Date()) {
  const order = await Order.findOne({ $or: [{ 'khalti.pidx': pidx }, { 'khalti.attempts.pidx': pidx }] });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (order.isPaid) return { httpStatus: 200, alreadyProcessed: true, khaltiStatus: 'Completed', order };

  const lookup = await khaltiService.lookup(pidx); // 502 on transport failure
  const status = lookup.status;
  const isCurrentPidx = order.khalti?.pidx === pidx;

  if (status === 'Completed') {
    const expected = order.pricing.total * 100;
    if (!Number.isFinite(lookup.totalAmount) || lookup.totalAmount !== expected) {
      console.error(
        `[khalti] AMOUNT MISMATCH order=${order.orderNumber} pidx=${pidx} paid=${lookup.totalAmount} expected=${expected} — not marked paid`,
      );
      throw new AppError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match the order total');
    }
    const result = await finalizeOnlinePayment(
      order,
      {
        method: 'Khalti',
        set: {
          'khalti.pidx': pidx,
          'khalti.transactionId': lookup.transactionId,
          'khalti.lookupStatus': 'Completed',
          'khalti.verifiedAt': now,
          ...(mobile && MOBILE_RE.test(mobile) ? { 'khalti.mobile': mobile } : {}),
        },
        ref: lookup.transactionId,
      },
      now,
    );
    if (result.late) throw lateError();
    return { httpStatus: 200, alreadyProcessed: result.alreadyProcessed, khaltiStatus: 'Completed', order: result.order };
  }

  if (status === 'User canceled' || status === 'Expired') {
    let updated = order;
    if (isCurrentPidx) {
      updated =
        (await Order.findOneAndUpdate(
          { _id: order._id, isPaid: false, 'khalti.pidx': pidx },
          {
            $set: {
              'khalti.lookupStatus': status,
              ...(order.paymentMethod === 'Khalti' && order.paymentStatus === 'Pending' ? { paymentStatus: 'Failed' } : {}),
            },
          },
          { returnDocument: 'after' },
        )) || (await Order.findById(order._id));
    }
    const canPay = canPayOrder(updated, now);
    throw new AppError(
      402,
      'PAYMENT_NOT_COMPLETE',
      status === 'Expired' ? 'The Khalti payment session expired' : 'The Khalti payment was cancelled',
      [{ field: 'status', message: status, orderId: String(order._id), khaltiStatus: status, canPay }],
    );
  }

  if (status === 'Pending' || status === 'Initiated') {
    if (isCurrentPidx) await Order.updateOne({ _id: order._id, isPaid: false }, { $set: { 'khalti.lookupStatus': status } });
    return { httpStatus: 202, khaltiStatus: status, order: await Order.findById(order._id) };
  }

  // Refunded / Partially Refunded
  if (isCurrentPidx) await Order.updateOne({ _id: order._id }, { $set: { 'khalti.lookupStatus': status } });
  throw new AppError(409, 'PAYMENT_REFUNDED', `Khalti reports this payment as ${status.toLowerCase()}`, [
    { field: 'status', message: status, orderId: String(order._id), khaltiStatus: status },
  ]);
}


export default { startKhaltiAttempt, startFirstKhaltiAttempt, initiateKhaltiPayment, verifyKhaltiPayment };
