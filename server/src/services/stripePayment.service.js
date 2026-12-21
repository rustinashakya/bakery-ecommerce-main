/* eslint-disable no-console */
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import { getOrderForUser } from './order.service.js';
import { finalizeOnlinePayment, lateError } from './payment.service.js';
import { getSettings } from './settings.service.js';
import { checkAvailability } from './stock.service.js';
import { stripeService } from './stripe.service.js';

// Stripe Checkout payment flow. Shares the finalizer, expiry, switch-to-COD and Refund Due
// paths with Khalti and eSewa; only the gateway calls differ.

const log = (...args) => {
  if (process.env.NODE_ENV !== 'test') console.log('[stripe]', ...args); // never logs the secret key
};

const canPayOrder = (o, now = new Date()) =>
  o.paymentMethod === 'Stripe' && !o.isPaid && o.status === 'Pending' && !!o.expiresAt && new Date(o.expiresAt) > now;

const paymentPayload = (order) => ({
  method: 'Stripe',
  paymentUrl: order.stripe?.url || null,
  sessionId: order.stripe?.sessionId || null,
  expiresAt: order.expiresAt,
});

const notPayable = () => new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid. Please refresh.');

/**
 * Create a new Checkout session for an unpaid Stripe order and record it. The attempt number is
 * taken before calling Stripe, so every call has its own idempotency key and only the newest
 * attempt is recorded. Throws 502 PAYMENT_GATEWAY_UNAVAILABLE or 409 ORDER_NOT_PAYABLE (lost race).
 * Returns { order, payment }.
 */
export async function startStripeAttempt(order, now = new Date()) {
  const payable = { _id: order._id, paymentMethod: 'Stripe', isPaid: false, status: 'Pending' };
  const claimed = await Order.findOneAndUpdate(payable, { $inc: { 'stripe.attempt': 1 } }, { returnDocument: 'after' });
  if (!claimed) throw notPayable();
  const { attempt } = claimed.stripe;
  const attemptId = `${claimed.orderNumber}-S${attempt}`;
  const session = await stripeService.createSession(claimed, { attemptId });
  const updated = await Order.findOneAndUpdate(
    { ...payable, 'stripe.attempt': attempt },
    {
      $set: {
        'stripe.sessionId': session.sessionId,
        'stripe.url': session.url,
        'stripe.expiresAt': session.expiresAt,
        'stripe.status': 'open',
        ...(claimed.paymentStatus === 'Failed' ? { paymentStatus: 'Pending' } : {}),
      },
      $push: { 'stripe.attempts': { sessionId: session.sessionId, attemptId, createdAt: now } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw notPayable();
  log('session', String(updated._id), attemptId, session.sessionId);
  return { order: updated, payment: paymentPayload(updated) };
}

/**
 * First attempt right after order placement. Never loses the order: a gateway failure returns
 * paymentUrl null + error so the client can retry or switch to COD.
 */
export async function startFirstStripeAttempt(order, now = new Date()) {
  try {
    return await startStripeAttempt(order, now);
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PAYMENT_GATEWAY_UNAVAILABLE';
    const message = err instanceof AppError ? err.message : "We couldn't reach Stripe right now. Please try again.";
    if (!(err instanceof AppError)) console.error('[stripe] first attempt failed:', err?.message || err);
    const fresh = (await Order.findById(order._id)) || order;
    return {
      order: fresh,
      payment: { method: 'Stripe', paymentUrl: null, sessionId: null, expiresAt: fresh.expiresAt, error: { code, message } },
    };
  }
}

const isPaidSession = (s) => s.status === 'complete' && s.paymentStatus === 'paid';

/** Record a paid session on its order, after checking it is for this order and the exact amount. */
async function finalizeSession(order, session, now) {
  const expected = order.pricing.total * 100;
  if (session.currency !== 'npr' || session.amountTotal !== expected || session.orderId !== String(order._id)) {
    console.error(
      `[stripe] PAYMENT MISMATCH order=${order.orderNumber} session=${session.sessionId} paid=${session.amountTotal} ${session.currency} expected=${expected} npr — not marked paid`,
    );
    throw new AppError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match the order total');
  }
  const result = await finalizeOnlinePayment(
    order,
    {
      method: 'Stripe',
      set: {
        'stripe.sessionId': session.sessionId,
        'stripe.paymentIntentId': session.paymentIntentId,
        'stripe.status': 'complete',
        'stripe.verifiedAt': now,
      },
      ref: session.paymentIntentId,
    },
    now,
  );
  if (result.late) throw lateError();
  return result;
}

/**
 * POST /payments/stripe/initiate — errors mirror Khalti initiate. Reuses the current session while it is open.
 * Returns { payment } or, when the current session was already paid, { alreadyPaid: true, order }.
 */
export async function initiateStripePayment(user, orderId, now = new Date()) {
  const order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  if (order.paymentMethod !== 'Stripe') throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'This order is not a Stripe order');
  if (order.isPaid) throw new AppError(409, 'ORDER_ALREADY_PAID', 'This order is already paid');
  if (order.status !== 'Pending') throw new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid');
  if (!order.expiresAt || order.expiresAt <= now) throw new AppError(410, 'ORDER_EXPIRED', 'The payment window for this order has expired');
  if (!(await getSettings()).stripeEnabled) {
    throw new AppError(400, 'PAYMENT_METHOD_UNAVAILABLE', 'Card payments are currently unavailable');
  }

  let session = null;
  if (order.stripe?.sessionId) {
    try {
      session = await stripeService.getSession(order.stripe.sessionId);
    } catch (err) {
      if (!err.notFound) throw err; // unknown state: a second session could charge the customer twice
    }
  }
  // Before the stock check: money already taken must be recorded either way.
  if (session && isPaidSession(session)) {
    const result = await finalizeSession(order, session, now);
    return { alreadyPaid: true, order: result.order };
  }

  const failures = await checkAvailability(order.items);
  if (failures.length) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', failures);
  if (session?.status === 'open' && order.stripe.url) return { payment: paymentPayload(order) };
  return { payment: (await startStripeAttempt(order, now)).payment };
}

/**
 * POST /payments/stripe/verify { sessionId } — no auth: Stripe's answer to our secret key is the proof.
 * Returns { alreadyProcessed, order } or throws AppError.
 */
export async function verifyStripePayment({ sessionId }, now = new Date()) {
  const order = await Order.findOne({ $or: [{ 'stripe.sessionId': sessionId }, { 'stripe.attempts.sessionId': sessionId }] });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (order.isPaid) return { alreadyProcessed: true, order };

  const session = await stripeService.getSession(sessionId); // 502 on transport failure
  if (isPaidSession(session)) return finalizeSession(order, session, now);

  const expired = session.status === 'expired';
  // An old attempt's state must not overwrite the current one.
  const updated =
    (await Order.findOneAndUpdate(
      { _id: order._id, isPaid: false, 'stripe.sessionId': sessionId },
      {
        $set: {
          'stripe.status': session.status,
          ...(expired && order.paymentMethod === 'Stripe' && order.paymentStatus === 'Pending' ? { paymentStatus: 'Failed' } : {}),
        },
      },
      { returnDocument: 'after' },
    )) || (await Order.findById(order._id));
  throw new AppError(402, 'PAYMENT_NOT_COMPLETE', expired ? 'The card payment session expired' : 'The card payment was not completed', [
    {
      field: 'status',
      message: session.status,
      orderId: String(order._id),
      stripeStatus: session.status,
      paymentStatus: updated.paymentStatus,
      canPay: canPayOrder(updated, now),
    },
  ]);
}

/**
 * Record card payments whose customer never came back from Stripe (closed tab, lost connection), including
 * ones paid after the order was cancelled or switched to COD. Runs before the expiry job.
 * Only looks at sessions from the last 24 h. Returns the number of payments recorded.
 */
export async function reconcileOpenStripeSessions(now = new Date()) {
  const orders = await Order.find({
    isPaid: false,
    'stripe.sessionId': { $type: 'string' },
    'stripe.status': 'open',
    'stripe.expiresAt': { $gt: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
  })
    .sort({ 'stripe.expiresAt': 1 })
    .limit(50)
    .select('stripe.sessionId')
    .lean();
  let recorded = 0;
  for (const { _id, stripe } of orders) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const { alreadyProcessed } = await verifyStripePayment({ sessionId: stripe.sessionId }, now);
      if (!alreadyProcessed) recorded += 1;
    } catch (err) {
      if (err.code === 'ORDER_EXPIRED') recorded += 1; // paid too late: now Refund Due
      else if (err.code === 'PAYMENT_AMOUNT_MISMATCH') {
        // Already logged; needs a person, so don't check it again.
        // eslint-disable-next-line no-await-in-loop
        await Order.updateOne({ _id, isPaid: false }, { $set: { 'stripe.status': 'mismatch' } });
      } else if (err.code === 'PAYMENT_GATEWAY_UNAVAILABLE' && !err.notFound) break; // Stripe is unreachable: next run
      else if (!(err instanceof AppError)) console.error('[stripe] check failed:', String(_id), err.message);
    }
  }
  return recorded;
}
