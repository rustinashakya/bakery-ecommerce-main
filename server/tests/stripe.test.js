// Stripe Checkout. Never hits the network: a fake client is injected with setStripeClient().
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import env from '../src/config/env.js';
import Coupon from '../src/models/Coupon.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import StoreSettings from '../src/models/StoreSettings.js';
import { emailService } from '../src/services/email.service.js';
import { expireStaleEsewaOrders } from '../src/services/order.service.js';
import { invalidateSettingsCache } from '../src/services/settings.service.js';
import { resetStripeClient, setStripeClient } from '../src/services/stripe.service.js';
import { reconcileOpenStripeSessions } from '../src/services/stripePayment.service.js';
import {
  addToCart, adminAgent, app, createCoupon, createProduct, customerAgent, flush, orderBody, request, useTestDb,
} from './helpers/index.js';

useTestDb();

const KEY = ['sk', 'test', 'notARealKey0123456789'].join('_');
const MIN = 60 * 1000;
const originalKey = env.STRIPE_SECRET_KEY;

// ── Fake Stripe ──
let creates; // [{ params, options, id }]
let retrieves; // [id]
let sessions; // id → session
let byKey; // idempotency key → { body, session }
let createHook; // called before / after a session is made; may throw
let retrieveError;

const stripeError = (message, extra = {}) => Object.assign(new Error(message), { type: 'StripeConnectionError', ...extra });

const fakeStripe = () => ({
  checkout: {
    sessions: {
      async create(params, options = {}) {
        createHook.before?.();
        const body = JSON.stringify(params);
        const known = byKey.get(options.idempotencyKey);
        if (known) {
          // Stripe replays the first result for an identical request and rejects a different one.
          if (known.body !== body) {
            throw stripeError('Keys for idempotent requests can only be used with the same parameters they were first used with.', {
              type: 'StripeIdempotencyError', statusCode: 400,
            });
          }
          return known.session;
        }
        const id = `cs_test_a${creates.length + 1}Zz9`;
        const session = {
          id,
          object: 'checkout.session',
          url: `https://checkout.stripe.com/c/pay/${id}#secretfragment`,
          status: 'open',
          payment_status: 'unpaid',
          amount_total: params.line_items[0].price_data.unit_amount * params.line_items[0].quantity,
          currency: params.line_items[0].price_data.currency,
          client_reference_id: params.client_reference_id,
          metadata: params.metadata,
          expires_at: params.expires_at,
          payment_intent: null,
          livemode: false,
        };
        creates.push({ params, options, id });
        sessions[id] = session;
        if (options.idempotencyKey) byKey.set(options.idempotencyKey, { body, session });
        createHook.after?.();
        return session;
      },
      async retrieve(id) {
        retrieves.push(id);
        if (retrieveError) throw retrieveError;
        if (!sessions[id]) throw stripeError(`No such checkout.session: ${id}`, { type: 'StripeInvalidRequestError', code: 'resource_missing', statusCode: 404 });
        return sessions[id];
      },
    },
  },
});
const pay = (id, extra = {}) => Object.assign(sessions[id], { status: 'complete', payment_status: 'paid', payment_intent: `pi_${id}`, ...extra });

const setKey = (key) => {
  env.STRIPE_SECRET_KEY = key;
  invalidateSettingsCache();
};

let mailSpy;
beforeEach(() => {
  creates = [];
  retrieves = [];
  sessions = {};
  byKey = new Map();
  createHook = {};
  retrieveError = null;
  setKey(KEY);
  setStripeClient(fakeStripe());
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
  jest.spyOn(console, 'error').mockImplementation(() => {}); // gateway errors are logged by design
});
afterEach(() => {
  resetStripeClient();
  setKey(originalKey);
  jest.restoreAllMocks();
});

const verify = (sessionId) => request(app).post('/api/payments/stripe/verify').send({ sessionId });
const initiate = (agent, orderId) => agent.post('/api/payments/stripe/initiate').send({ orderId });
const saveSettings = (admin, body) => admin.put('/api/admin/settings').send(body);
const dbOrder = (order) => Order.findById(order._id).lean();
const stockOf = async (product) => (await Product.findById(product._id)).stock;
const codeOf = (res) => [res.status, res.body.error?.code];

async function stripeOrder({ stock = 10, qty = 2, price = 900, coupon, type = 'pickup' } = {}) {
  const product = await createProduct({ stock, variants: [{ label: 'Cake', price }] });
  const c = await customerAgent();
  await addToCart(c.agent, product, qty);
  if (coupon) expect((await c.agent.post('/api/cart/coupon').send({ code: coupon })).status).toBe(200);
  const res = await c.agent.post('/api/orders').send(orderBody({ paymentMethod: 'Stripe', fulfillmentType: type }));
  expect(res.status).toBe(201);
  return { ...c, product, res, order: res.body.data.order, payment: res.body.data.payment };
}

describe('placing a Stripe order', () => {
  test('returns the hosted page URL; order stays unpaid, stock untouched, cart cleared, no email yet', async () => {
    const { order, payment, product, agent } = await stripeOrder();
    expect(order).toMatchObject({ paymentMethod: 'Stripe', status: 'Pending', paymentStatus: 'Pending', isPaid: false });
    expect(payment).toMatchObject({ method: 'Stripe', sessionId: creates[0].id, paymentUrl: sessions[creates[0].id].url });
    expect(new Date(payment.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await stockOf(product)).toBe(10);
    expect((await agent.get('/api/cart')).body.data.cart.items).toHaveLength(0);
    const db = await dbOrder(order);
    expect(db.stripe).toMatchObject({ sessionId: creates[0].id, attempt: 1 });
    expect(db.stripe.attempts.map((a) => a.sessionId)).toEqual([creates[0].id]);
    await flush();
    expect(mailSpy).not.toHaveBeenCalled();
  });

  test('session parameters: one NPR line for total × 100, references, URLs and idempotency key', async () => {
    const { order, user } = await stripeOrder({ type: 'delivery' });
    expect(creates).toHaveLength(1);
    const { params, options } = creates[0];
    expect(params).toMatchObject({
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      adaptive_pricing: { enabled: false },
      customer_email: user.email,
      client_reference_id: String(order._id),
      metadata: { orderId: String(order._id), orderNumber: order.orderNumber },
      success_url: `${env.CLIENT_URL}/payment/stripe/return?session_id={CHECKOUT_SESSION_ID}&order=${order._id}`,
      cancel_url: `${env.CLIENT_URL}/payment/stripe/return?cancelled=1&order=${order._id}`,
    });
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0]).toMatchObject({
      quantity: 1,
      price_data: { currency: 'npr', unit_amount: order.pricing.total * 100, product_data: { name: `Artisan Bakery order ${order.orderNumber}` } },
    });
    expect(options.idempotencyKey).toBe(`${order.orderNumber}-S1`);
  });

  test('the charged amount follows a coupon and is always a whole number', async () => {
    await createCoupon({ code: 'WELCOME10' });
    const { order } = await stripeOrder({ qty: 1, price: 777, coupon: 'WELCOME10' });
    const { unit_amount: amount } = creates[0].params.line_items[0].price_data;
    expect(order.pricing.discount).toBeGreaterThan(0);
    expect(amount).toBe(order.pricing.total * 100);
    expect(Number.isInteger(amount)).toBe(true);
  });

  test.each([10, 60])('expires_at is whole seconds and over 30 minutes ahead (payment window %i min)', async (minutes) => {
    const { agent: admin } = await adminAgent();
    expect((await saveSettings(admin, { onlinePaymentWindowMinutes: minutes })).status).toBe(200);
    const before = Date.now();
    const { order } = await stripeOrder();
    const at = creates[0].params.expires_at;
    expect(Number.isInteger(at)).toBe(true);
    expect(at * 1000 - before).toBeGreaterThanOrEqual(30 * MIN);
    expect(at * 1000 - before).toBeLessThan((Math.max(minutes, 31) + 1) * MIN);
    if (minutes === 60) expect(Math.abs(at * 1000 - new Date(order.expiresAt).getTime())).toBeLessThanOrEqual(1000);
  });

  test.each([
    ['network failure', () => stripeError('connect ETIMEDOUT')],
    ['invalid key', () => stripeError(`Invalid API Key provided: ${KEY}`, { type: 'StripeAuthenticationError', statusCode: 401 })],
    ['rejected request', () => stripeError('Amount too small', { type: 'StripeInvalidRequestError', statusCode: 400 })],
  ])('%s keeps the order and returns paymentUrl null with an error', async (_label, make) => {
    createHook.before = () => { throw make(); };
    const { order, payment, product, res } = await stripeOrder();
    expect(payment).toMatchObject({ method: 'Stripe', paymentUrl: null, error: { code: 'PAYMENT_GATEWAY_UNAVAILABLE' } });
    expect(JSON.stringify(res.body)).not.toMatch(/ETIMEDOUT|Invalid API Key|Amount too small/);
    expect(JSON.stringify(res.body)).not.toContain(KEY);
    expect(await dbOrder(order)).toMatchObject({ status: 'Pending', paymentStatus: 'Pending', paymentMethod: 'Stripe', isPaid: false });
    expect(await stockOf(product)).toBe(10);
  });

  test('without an injected client nothing reaches the network and the order is kept', async () => {
    resetStripeClient();
    const { payment } = await stripeOrder();
    expect(payment).toMatchObject({ paymentUrl: null, error: { code: 'PAYMENT_GATEWAY_UNAVAILABLE' } });
  });
});

describe('POST /payments/stripe/initiate', () => {
  test('an open session is reused, not duplicated', async () => {
    const { agent, order, payment } = await stripeOrder();
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data.payment).toMatchObject({ method: 'Stripe', paymentUrl: payment.paymentUrl, sessionId: payment.sessionId });
    expect(creates).toHaveLength(1);
    expect((await dbOrder(order)).stripe.attempts).toHaveLength(1);
  });

  test('an expired session is replaced; the old id is kept and the order deadline is not extended', async () => {
    const { agent, order, payment } = await stripeOrder();
    sessions[payment.sessionId].status = 'expired';
    await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: 'Failed' } });
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data.payment.sessionId).toBe(creates[1].id);
    expect(creates[1].options.idempotencyKey).toBe(`${order.orderNumber}-S2`);
    const db = await dbOrder(order);
    expect(db.stripe.attempts.map((a) => a.sessionId)).toEqual([payment.sessionId, creates[1].id]);
    expect(db.paymentStatus).toBe('Pending');
    expect(db.expiresAt.getTime()).toBe(new Date(order.expiresAt).getTime());
  });

  test('a session that was paid meanwhile is finalized instead of charging again', async () => {
    const { agent, order, payment, product } = await stripeOrder();
    pay(payment.sessionId);
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ alreadyPaid: true, order: { _id: order._id, isPaid: true, paymentStatus: 'Paid' } });
    expect(creates).toHaveLength(1);
    expect(await stockOf(product)).toBe(8);
  });

  test('works after the first attempt failed at the gateway', async () => {
    createHook.before = () => { throw stripeError('connect ETIMEDOUT'); };
    const { agent, order } = await stripeOrder();
    createHook = {};
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data.payment.paymentUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  });

  test('works after Stripe created the session but its answer was lost', async () => {
    createHook.after = () => { throw stripeError('socket hang up'); };
    const { agent, order, payment } = await stripeOrder();
    expect(payment.paymentUrl).toBeNull();
    createHook = {};
    await new Promise((r) => { setTimeout(r, 1100); }); // expires_at has whole-second precision
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data.payment.paymentUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  });

  test('anonymous 401, another customer 404, malformed id 400; Stripe is not called', async () => {
    const { order } = await stripeOrder();
    expect((await initiate(request(app), order._id)).status).toBe(401);
    const other = await customerAgent();
    expect(codeOf(await initiate(other.agent, order._id))).toEqual([404, 'ORDER_NOT_FOUND']);
    expect((await initiate(other.agent, 'nope')).status).toBe(400);
    expect(creates).toHaveLength(1);
    expect(retrieves).toHaveLength(0);
  });

  test('refusals match Khalti: wrong method, paid, cancelled, expired, disabled, gateway down', async () => {
    const { agent, order } = await stripeOrder();
    const { agent: admin } = await adminAgent();
    const set = (s) => Order.updateOne({ _id: order._id }, { $set: s });

    await set({ paymentMethod: 'COD' });
    expect(codeOf(await initiate(agent, order._id))).toEqual([400, 'INVALID_PAYMENT_METHOD']);
    await set({ paymentMethod: 'Stripe', isPaid: true });
    expect(codeOf(await initiate(agent, order._id))).toEqual([409, 'ORDER_ALREADY_PAID']);
    await set({ isPaid: false, status: 'Cancelled' });
    expect(codeOf(await initiate(agent, order._id))).toEqual([409, 'ORDER_NOT_PAYABLE']);
    await set({ status: 'Pending', expiresAt: new Date(Date.now() - 1000) });
    expect(codeOf(await initiate(agent, order._id))).toEqual([410, 'ORDER_EXPIRED']);
    await set({ expiresAt: new Date(Date.now() + 10 * MIN) });
    await saveSettings(admin, { stripeEnabled: false });
    expect(codeOf(await initiate(agent, order._id))).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    await saveSettings(admin, { stripeEnabled: true });
    createHook.before = () => { throw stripeError('down'); };
    retrieveError = stripeError('down');
    expect(codeOf(await initiate(agent, order._id))).toEqual([502, 'PAYMENT_GATEWAY_UNAVAILABLE']);
    expect((await dbOrder(order)).stripe.attempts).toHaveLength(1);
  });
});

describe('POST /payments/stripe/verify', () => {
  test('paid session → paid once: stock, coupon, one email, and only a short order summary', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { order, payment, product, user } = await stripeOrder({ coupon: 'WELCOME10' });
    pay(payment.sessionId);
    const res = await verify(payment.sessionId);
    expect(res.status).toBe(200);
    expect(res.body.data.alreadyProcessed).toBe(false);
    expect(res.body.data.order).toMatchObject({
      _id: order._id, orderNumber: order.orderNumber, status: 'Pending', paymentStatus: 'Paid', paymentMethod: 'Stripe', isPaid: true, total: order.pricing.total,
    });
    for (const k of ['items', 'fulfillment', 'customer', 'address', 'user', 'statusHistory', 'stripe']) expect(res.body.data.order).not.toHaveProperty(k);
    expect(JSON.stringify(res.body)).not.toContain(user.email);
    expect(await stockOf(product)).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    const db = await dbOrder(order);
    expect(db).toMatchObject({ isPaid: true, paymentStatus: 'Paid', stockDecremented: true, couponCounted: true, expiresAt: null });
    expect(db.stripe.paymentIntentId).toBe(`pi_${payment.sessionId}`);
    expect(db.stripe.verifiedAt).toBeInstanceOf(Date);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test('repeating it changes nothing and does not ask Stripe again', async () => {
    const { payment, product } = await stripeOrder();
    pay(payment.sessionId);
    expect((await verify(payment.sessionId)).status).toBe(200);
    const asked = retrieves.length;
    const again = await verify(payment.sessionId);
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyProcessed).toBe(true);
    expect(retrieves).toHaveLength(asked);
    expect(await stockOf(product)).toBe(8);
  });

  test('simultaneous verifies → one stock decrement, one coupon use, one email', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { payment, product } = await stripeOrder({ coupon: 'WELCOME10' });
    pay(payment.sessionId);
    const all = await Promise.all(Array.from({ length: 5 }, () => verify(payment.sessionId)));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(all.filter((r) => r.body.data.alreadyProcessed === false)).toHaveLength(1);
    expect(await stockOf(product)).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['an amount that is too low', (s) => { s.amount_total -= 100; }],
    ['an amount that is too high', (s) => { s.amount_total += 100; }],
    ['a missing amount', (s) => { s.amount_total = null; }],
    ['another currency', (s) => { s.currency = 'usd'; }],
  ])('%s → 400 PAYMENT_AMOUNT_MISMATCH, never paid', async (_label, change) => {
    const { order, payment, product } = await stripeOrder();
    change(pay(payment.sessionId));
    expect(codeOf(await verify(payment.sessionId))).toEqual([400, 'PAYMENT_AMOUNT_MISMATCH']);
    expect(await dbOrder(order)).toMatchObject({ isPaid: false, stockDecremented: false });
    expect(await stockOf(product)).toBe(10);
  });

  test('a session made for another order is refused', async () => {
    const a = await stripeOrder();
    const b = await stripeOrder();
    pay(a.payment.sessionId, { metadata: { orderId: String(b.order._id), orderNumber: b.order.orderNumber }, client_reference_id: String(b.order._id) });
    expect(codeOf(await verify(a.payment.sessionId))).toEqual([400, 'PAYMENT_AMOUNT_MISMATCH']);
    expect((await dbOrder(a.order)).isPaid).toBe(false);
    expect((await dbOrder(b.order)).isPaid).toBe(false);
  });

  test('open → 402, still payable and still Pending', async () => {
    const { order, payment } = await stripeOrder();
    const res = await verify(payment.sessionId);
    expect(codeOf(res)).toEqual([402, 'PAYMENT_NOT_COMPLETE']);
    expect(res.body.error.details[0]).toMatchObject({ orderId: order._id, stripeStatus: 'open', canPay: true });
    expect(await dbOrder(order)).toMatchObject({ isPaid: false, paymentStatus: 'Pending' });
  });

  test('expired → 402, payment Failed, and the customer can try again', async () => {
    const { agent, order, payment } = await stripeOrder();
    sessions[payment.sessionId].status = 'expired';
    const res = await verify(payment.sessionId);
    expect(codeOf(res)).toEqual([402, 'PAYMENT_NOT_COMPLETE']);
    expect(res.body.error.details[0]).toMatchObject({ orderId: order._id, stripeStatus: 'expired', canPay: true });
    expect(await dbOrder(order)).toMatchObject({ isPaid: false, paymentStatus: 'Failed', status: 'Pending' });
    expect((await initiate(agent, order._id)).status).toBe(200);
    expect((await dbOrder(order)).paymentStatus).toBe('Pending');
  });

  test.each(['unpaid', 'no_payment_required'])('complete but payment_status %s is not accepted as paid', async (paymentStatus) => {
    const { order, payment, product } = await stripeOrder();
    pay(payment.sessionId, { payment_status: paymentStatus });
    const res = await verify(payment.sessionId);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect((await dbOrder(order)).isPaid).toBe(false);
    expect(await stockOf(product)).toBe(10);
  });

  test('an old expired session does not mark a newer attempt as failed', async () => {
    const { agent, order, payment } = await stripeOrder();
    sessions[payment.sessionId].status = 'expired';
    expect((await initiate(agent, order._id)).status).toBe(200);
    expect((await verify(payment.sessionId)).status).toBe(402);
    expect((await dbOrder(order)).paymentStatus).toBe('Pending');
  });

  test('an earlier session that was paid still pays the order', async () => {
    const { agent, order, payment } = await stripeOrder();
    sessions[payment.sessionId].status = 'expired';
    await initiate(agent, order._id);
    pay(payment.sessionId);
    expect((await verify(payment.sessionId)).status).toBe(200);
    expect((await dbOrder(order)).isPaid).toBe(true);
  });

  test('Stripe unreachable → 502, order unchanged, works later', async () => {
    const { order, payment } = await stripeOrder();
    pay(payment.sessionId);
    retrieveError = stripeError(`Invalid API Key provided: ${KEY}`);
    const res = await verify(payment.sessionId);
    expect(codeOf(res)).toEqual([502, 'PAYMENT_GATEWAY_UNAVAILABLE']);
    expect(JSON.stringify(res.body)).not.toContain(KEY);
    expect(await dbOrder(order)).toMatchObject({ isPaid: false, paymentStatus: 'Pending', status: 'Pending' });
    retrieveError = null;
    expect((await verify(payment.sessionId)).status).toBe(200);
  });

  test('unknown session → 404 without asking Stripe', async () => {
    expect(codeOf(await verify('cs_test_unknown123'))).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(retrieves).toHaveLength(0);
  });

  test.each([
    ['missing', undefined],
    ['wrong prefix', 'pi_test_abc'],
    ['bad characters', 'cs_test_abc/../x'],
    ['too long', `cs_test_${'a'.repeat(250)}`],
    ['trailing newline', 'cs_test_abc\n'],
    ['object', { $ne: null }],
  ])('malformed session id (%s) → 400', async (_label, sessionId) => {
    expect((await verify(sessionId)).status).toBe(400);
    expect(retrieves).toHaveLength(0);
  });

  test('payment after the order expired → 409, Refund Due, no stock or coupon change', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { order, payment, product } = await stripeOrder({ coupon: 'WELCOME10' });
    expect(await expireStaleEsewaOrders(new Date(Date.now() + 31 * MIN))).toBe(1);
    pay(payment.sessionId);
    expect(codeOf(await verify(payment.sessionId))).toEqual([409, 'ORDER_EXPIRED']);
    expect(await dbOrder(order)).toMatchObject({ status: 'Cancelled', isPaid: true, paymentStatus: 'Refund Due', paymentMethod: 'Stripe' });
    expect(await stockOf(product)).toBe(10);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(0);
  });

  test('payment after switching to cash → back to Stripe and Paid, stock and coupon counted once', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { agent, order, payment, product } = await stripeOrder({ coupon: 'WELCOME10' });
    const sw = await agent.post(`/api/orders/${order._id}/switch-to-cod`).send({});
    expect(sw.status).toBe(200);
    expect(sw.body.data.order.paymentMethod).toBe('COD');
    expect(await stockOf(product)).toBe(8);
    pay(payment.sessionId);
    expect((await verify(payment.sessionId)).status).toBe(200);
    expect(await dbOrder(order)).toMatchObject({ paymentMethod: 'Stripe', isPaid: true, paymentStatus: 'Paid' });
    expect(await stockOf(product)).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
  });

  test('still works when card payments were turned off after the customer paid', async () => {
    const { payment } = await stripeOrder();
    const { agent: admin } = await adminAgent();
    expect((await saveSettings(admin, { stripeEnabled: false })).status).toBe(200);
    pay(payment.sessionId);
    expect((await verify(payment.sessionId)).status).toBe(200);
  });
});

describe('elsewhere in the shop', () => {
  test('the expiry job cancels unpaid Stripe orders and leaves paid ones', async () => {
    const a = await stripeOrder();
    const b = await stripeOrder();
    pay(b.payment.sessionId);
    await verify(b.payment.sessionId);
    expect(await expireStaleEsewaOrders(new Date(Date.now() + 31 * MIN))).toBe(1);
    expect((await dbOrder(a.order)).status).toBe('Cancelled');
    expect((await dbOrder(b.order)).status).toBe('Pending');
  });

  test('admin: unpaid cannot be confirmed; paid can, and cancelling it makes a refund due', async () => {
    const { order, payment } = await stripeOrder();
    const { agent: admin } = await adminAgent();
    const status = (s) => admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: s, note: 'QA' });
    expect(codeOf(await status('Confirmed'))).toEqual([409, 'PAYMENT_REQUIRED']);
    pay(payment.sessionId);
    await verify(payment.sessionId);
    expect((await status('Confirmed')).status).toBe(200);
    const cancelled = await status('Cancelled');
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.order.paymentStatus).toBe('Refund Due');
  });

  test('canPay, admin filter and payment breakdown include Stripe', async () => {
    const { agent, order } = await stripeOrder();
    expect((await agent.get(`/api/orders/${order._id}`)).body.data.order.canPay).toBe(true);
    const { agent: admin } = await adminAgent();
    const list = await admin.get('/api/admin/orders?paymentMethod=Stripe');
    expect(list.status).toBe(200);
    expect(list.body.data.map((o) => o._id)).toEqual([order._id]);
    expect((await admin.get('/api/admin/stats')).body.data.paymentBreakdown).toHaveProperty('Stripe');
  });

  test('payment endpoints do not accept orders of another method', async () => {
    const { agent, order } = await stripeOrder();
    for (const method of ['khalti', 'esewa']) {
      // eslint-disable-next-line no-await-in-loop
      expect(codeOf(await agent.post(`/api/payments/${method}/initiate`).send({ orderId: order._id }))).toEqual([400, 'INVALID_PAYMENT_METHOD']);
    }
  });

  test('orders show the session and payment ids but never the payment page URL or the key', async () => {
    const { agent, order, payment, res } = await stripeOrder();
    const { agent: admin } = await adminAgent();
    const read = async () => [
      (await agent.get(`/api/orders/${order._id}`)).body,
      (await agent.get('/api/orders/my')).body,
      (await admin.get(`/api/orders/${order._id}`)).body,
      (await admin.get('/api/admin/orders')).body,
    ];
    const seen = [res.body.data.order, ...(await read())];
    const retried = (await initiate(agent, order._id)).body;
    pay(payment.sessionId);
    seen.push((await verify(payment.sessionId)).body, ...(await read()));
    expect(JSON.stringify(seen)).not.toMatch(/checkout\.stripe\.com|secretfragment/);
    const settings = [(await request(app).get('/api/settings')).body, (await admin.get('/api/admin/settings')).body];
    expect(JSON.stringify([res.body, retried, seen, settings])).not.toContain(KEY);

    const own = (await agent.get(`/api/orders/${order._id}`)).body.data.order.stripe;
    expect(own).toMatchObject({ sessionId: payment.sessionId, paymentIntentId: `pi_${payment.sessionId}` });
    expect(own).not.toHaveProperty('attempts');
    const full = (await admin.get(`/api/orders/${order._id}`)).body.data.order.stripe;
    expect(full.attempts).toHaveLength(1);
    expect(full.verifiedAt).toBeTruthy();
  });
});

describe('settings', () => {
  const publicSettings = async () => (await request(app).get('/api/settings')).body.data.settings;

  test('with a key: on by default, in both public and admin settings', async () => {
    const { agent: admin } = await adminAgent();
    const expected = { stripeEnabled: true, stripeAvailable: true, stripeTestMode: true };
    expect(await publicSettings()).toMatchObject(expected);
    expect((await admin.get('/api/admin/settings')).body.data.settings).toMatchObject(expected);
  });

  test.each([[['rk', 'test', 'x1'], true], [['sk', 'live', 'x1'], false], [['rk', 'live', 'x1'], false]])('key type %j → test mode %s', async (parts, testMode) => {
    setKey(parts.join('_'));
    expect(await publicSettings()).toMatchObject({ stripeAvailable: true, stripeTestMode: testMode });
  });

  test('without a key: off everywhere, orders refused, stored value kept', async () => {
    const { agent: admin } = await adminAgent();
    setKey('');
    const expected = { stripeEnabled: false, stripeAvailable: false, stripeTestMode: false };
    expect(await publicSettings()).toMatchObject(expected);
    const put = await saveSettings(admin, { stripeEnabled: false, deliveryFee: 175 });
    expect(put.status).toBe(200);
    expect(put.body.data.settings).toMatchObject({ ...expected, deliveryFee: 175 });
    const doc = await StoreSettings.findOne().lean();
    expect(doc.stripeEnabled).toBe(true);
    expect(doc).not.toHaveProperty('stripeAvailable');
    expect(doc).not.toHaveProperty('stripeTestMode');

    const { agent } = await customerAgent();
    await addToCart(agent, await createProduct());
    expect(codeOf(await agent.post('/api/orders').send(orderBody({ paymentMethod: 'Stripe' })))).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    expect(await Order.countDocuments()).toBe(0);
    setKey(KEY);
    expect((await publicSettings()).stripeEnabled).toBe(true);
  });

  test('turned off by the store: refused, cart kept, Stripe not called', async () => {
    const { agent: admin } = await adminAgent();
    expect((await saveSettings(admin, { stripeEnabled: false })).body.data.settings).toMatchObject({ stripeEnabled: false, stripeAvailable: true });
    const { agent } = await customerAgent();
    await addToCart(agent, await createProduct());
    expect(codeOf(await agent.post('/api/orders').send(orderBody({ paymentMethod: 'Stripe' })))).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    expect((await agent.get('/api/cart')).body.data.cart.items).toHaveLength(1);
    expect(creates).toHaveLength(0);
  });

  test('"at least one method" counts Stripe only while a key is set', async () => {
    const { agent: admin } = await adminAgent();
    const others = { esewaEnabled: false, khaltiEnabled: false, codEnabled: false };
    setKey('');
    expect((await saveSettings(admin, others)).status).toBe(400);
    setKey(KEY);
    expect((await saveSettings(admin, others)).status).toBe(200);
    expect((await saveSettings(admin, { stripeEnabled: false })).status).toBe(400);
  });
});

describe('customer pays but never returns from Stripe', () => {
  const later = () => new Date(Date.now() + 31 * MIN);

  test('the job records the payment before the expiry job can cancel the order', async () => {
    const { order, payment, product } = await stripeOrder();
    pay(payment.sessionId);
    expect(await reconcileOpenStripeSessions(later())).toBe(1);
    expect(await expireStaleEsewaOrders(later())).toBe(0);
    expect(await dbOrder(order)).toMatchObject({ status: 'Pending', isPaid: true, paymentStatus: 'Paid' });
    expect(await stockOf(product)).toBe(8);
    expect(await reconcileOpenStripeSessions(later())).toBe(0);
    expect(await stockOf(product)).toBe(8);
  });

  test('an unpaid session changes nothing and can still be paid', async () => {
    const { order } = await stripeOrder();
    expect(await reconcileOpenStripeSessions()).toBe(0);
    expect(await dbOrder(order)).toMatchObject({ status: 'Pending', isPaid: false, paymentStatus: 'Pending' });
  });

  test('paid after the order was cancelled → Refund Due', async () => {
    const { order, payment, agent } = await stripeOrder();
    expect((await agent.patch(`/api/orders/${order._id}/cancel`).send({ reason: 'Changed my mind' })).status).toBe(200);
    pay(payment.sessionId);
    expect(await reconcileOpenStripeSessions()).toBe(1);
    expect(await dbOrder(order)).toMatchObject({ status: 'Cancelled', isPaid: true, paymentStatus: 'Refund Due' });
  });

  test('a wrong amount is never recorded, and is checked only once', async () => {
    const { order, payment } = await stripeOrder();
    pay(payment.sessionId, { amount_total: 100 });
    expect(await reconcileOpenStripeSessions()).toBe(0);
    const checks = retrieves.length;
    expect(await reconcileOpenStripeSessions()).toBe(0);
    expect(retrieves).toHaveLength(checks);
    expect((await dbOrder(order)).isPaid).toBe(false);
  });

  test('a Stripe outage is left for the next run', async () => {
    const { order, payment } = await stripeOrder();
    pay(payment.sessionId);
    retrieveError = stripeError('down');
    expect(await reconcileOpenStripeSessions()).toBe(0);
    retrieveError = null;
    expect(await reconcileOpenStripeSessions()).toBe(1);
    expect((await dbOrder(order)).isPaid).toBe(true);
  });
});
