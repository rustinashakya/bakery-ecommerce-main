// v1.3 — Khalti KPG-2 (SPEC §18, contract §10.2 / §12A). Never hits the network: a fake HTTP client
// is injected with setKhaltiClient(), or khaltiService.initiate / lookup are spied on.
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import Coupon from '../src/models/Coupon.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import StoreSettings from '../src/models/StoreSettings.js';
import { emailService } from '../src/services/email.service.js';
import { buildAmountBreakdown, khaltiService, resetKhaltiClient, setKhaltiClient } from '../src/services/khalti.service.js';
import { expireStaleEsewaOrders } from '../src/services/order.service.js';
import { getSettings, invalidateSettingsCache } from '../src/services/settings.service.js';
import {
  addToCart,
  adminAgent,
  app,
  createCoupon,
  createProduct,
  customerAgent,
  flush,
  orderBody,
  request,
  useTestDb,
} from './helpers/index.js';

useTestDb();

// ── Fake Khalti ──
let calls;
let lookups; // pidx → { status, data } (raw HTTP shape) or function
let initiateResponse; // null → default success
let pidxSeq;
function fakeKhalti() {
  return async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === 'epayment/initiate/') {
      if (initiateResponse) return typeof initiateResponse === 'function' ? initiateResponse(body) : initiateResponse;
      pidxSeq += 1;
      const pidx = `PIDX${pidxSeq}abc`;
      return { status: 200, data: { pidx, payment_url: `https://test-pay.khalti.com/?pidx=${pidx}`, expires_at: '2026-12-17T15:00:00+05:45', expires_in: 1800 } };
    }
    if (path === 'epayment/lookup/') {
      const r = lookups[body.pidx];
      if (!r) return { status: 400, data: { detail: 'Not found.' } };
      return typeof r === 'function' ? r(body) : r;
    }
    return { status: 404, data: {} };
  };
}
const completed = (pidx, totalPaisa, extra = {}) => ({
  status: 200,
  data: { pidx, total_amount: totalPaisa, status: 'Completed', transaction_id: `TXN-${pidx}`, fee: 0, refunded: false, ...extra },
});
const statusBody = (pidx, status, http = 200, totalPaisa = 100000) => ({
  status: http,
  data: { pidx, total_amount: totalPaisa, status, transaction_id: null, fee: 0, refunded: status.includes('Refunded') },
});

let mailSpy;
beforeEach(() => {
  calls = [];
  lookups = {};
  initiateResponse = null;
  pidxSeq = 0;
  setKhaltiClient(fakeKhalti());
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
  jest.spyOn(console, 'error').mockImplementation(() => {}); // gateway errors are logged by design
});
afterEach(() => {
  resetKhaltiClient();
  jest.restoreAllMocks();
});

const verify = (pidx) => request(app).post('/api/payments/khalti/verify').send({ pidx });
const initiate = (agent, orderId) => agent.post('/api/payments/khalti/initiate').send({ orderId });

async function khaltiOrder({ stock = 10, qty = 2, price = 900, coupon, type = 'pickup', user = {} } = {}) {
  const product = await createProduct({ stock, variants: [{ label: 'Cake', price }] });
  const c = await customerAgent(user);
  await addToCart(c.agent, product, qty);
  if (coupon) expect((await c.agent.post('/api/cart/coupon').send({ code: coupon })).status).toBe(200);
  const res = await c.agent.post('/api/orders').send(orderBody({ paymentMethod: 'Khalti', fulfillmentType: type }));
  expect(res.status).toBe(201);
  return { ...c, product, res, order: res.body.data.order, payment: res.body.data.payment };
}

describe('order placement with Khalti', () => {
  test('201 with paymentUrl/pidx; initiate body in paisa, -K1, breakdown sums; no stock decrement; cart cleared; no email yet', async () => {
    const { order, payment, product, agent, user } = await khaltiOrder({ user: { phone: '9841234567' } });
    // pickup 2×900 = 1800, VAT 234 → 2034
    expect(order).toMatchObject({ paymentMethod: 'Khalti', status: 'Pending', paymentStatus: 'Pending', isPaid: false });
    expect(order.pricing.total).toBe(2034);
    expect(payment).toMatchObject({ method: 'Khalti', paymentUrl: 'https://test-pay.khalti.com/?pidx=PIDX1abc', pidx: 'PIDX1abc' });
    expect(new Date(payment.expiresAt).getTime()).toBe(new Date(order.expiresAt).getTime());
    const init = calls.find((c) => c.path === 'epayment/initiate/');
    expect(init.method).toBe('POST');
    expect(init.body).toMatchObject({
      amount: 203400,
      purchase_order_id: `${order.orderNumber}-K1`,
      purchase_order_name: `Artisan Bakery order ${order.orderNumber}`,
      merchant_order_id: String(order._id),
      customer_info: { name: user.name, email: user.email, phone: '9841234567' },
    });
    expect(init.body.return_url).toMatch(/\/payment\/khalti\/return$/);
    expect(init.body.website_url).toMatch(/\/$/);
    expect(init.body.amount_breakdown.reduce((s, l) => s + l.amount, 0)).toBe(init.body.amount);
    expect(init.body.amount_breakdown.every((l) => l.amount > 0)).toBe(true); // pickup: no zero Delivery line
    expect(init.body.amount_breakdown).toHaveLength(2);
    expect((await Product.findById(product._id)).stock).toBe(10);
    expect((await agent.get('/api/cart')).body.data.cart.items).toHaveLength(0);
    const db = await Order.findById(order._id).lean();
    expect(db.khalti).toMatchObject({ pidx: 'PIDX1abc', attempt: 1 });
    expect(db.khalti.attempts).toHaveLength(1);
    expect(db.khalti.attempts[0]).toMatchObject({ pidx: 'PIDX1abc', purchaseOrderId: `${order.orderNumber}-K1` });
    expect(db.stockDecremented).toBe(false);
    expect(new Date(order.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);
    await flush();
    expect(mailSpy).not.toHaveBeenCalled();
  });

  test('breakdown labels follow the contract (§12A.1): "Goods (after discount)", "VAT 13%", "Delivery"', async () => {
    await khaltiOrder({ type: 'delivery' });
    const labels = calls.find((c) => c.path === 'epayment/initiate/').body.amount_breakdown.map((l) => l.label);
    expect(labels).toEqual(['Goods (after discount)', 'VAT 13%', 'Delivery']);
  });

  test('amount_breakdown sums to amount for pricesIncludeTax:true with coupon and delivery fee', async () => {
    const { agent: admin } = await adminAgent();
    expect((await admin.put('/api/admin/settings').send({ pricesIncludeTax: true })).status).toBe(200);
    await createCoupon({ code: 'WELCOME10' });
    const { order } = await khaltiOrder({ type: 'delivery', qty: 1, price: 1500, coupon: 'WELCOME10' });
    // taxable 1350; tax = round(1350×.13/1.13) = 155; total = 1350 + 150
    expect(order.pricing).toMatchObject({ pricesIncludeTax: true, taxableAmount: 1350, tax: 155, deliveryFee: 150, total: 1500 });
    const body = calls.find((c) => c.path === 'epayment/initiate/').body;
    expect(body.amount).toBe(150000);
    expect(body.amount_breakdown.map((l) => l.amount)).toEqual([119500, 15500, 15000]);
    expect(body.amount_breakdown.reduce((s, l) => s + l.amount, 0)).toBe(150000);
  });

  test('buildAmountBreakdown invariant over many inclusive/exclusive pricings', () => {
    for (const pricesIncludeTax of [false, true]) {
      for (let t = 50; t < 6000; t += 113) {
        const tax = pricesIncludeTax ? Math.round((t * 0.13) / 1.13) : Math.round(t * 0.13);
        const deliveryFee = t % 2 ? 150 : 0;
        const total = (pricesIncludeTax ? t : t + tax) + deliveryFee;
        const lines = buildAmountBreakdown({ taxableAmount: t, tax, deliveryFee, total, pricesIncludeTax });
        expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(total * 100);
      }
    }
  });

  test.each([
    ['401 invalid key', { status: 401, data: { detail: 'Invalid token.' } }],
    ['400 validation', { status: 400, data: { amount: ['Amount should be greater than Rs. 10, that is 1000 paisa.'], error_key: 'validation_error' } }],
    ['500', { status: 500, data: '<html>oops</html>' }],
  ])('initiate failure (%s) keeps the order: 201, paymentUrl null + PAYMENT_GATEWAY_UNAVAILABLE', async (_l, resp) => {
    initiateResponse = resp;
    const { order, payment, product } = await khaltiOrder();
    expect(payment).toMatchObject({ method: 'Khalti', paymentUrl: null, error: { code: 'PAYMENT_GATEWAY_UNAVAILABLE' } });
    expect(JSON.stringify(payment.error)).not.toMatch(/Invalid token|<html>/);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ status: 'Pending', paymentStatus: 'Pending', paymentMethod: 'Khalti', isPaid: false });
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test('unmocked client (transport failure) → 201 with paymentUrl null + PAYMENT_GATEWAY_UNAVAILABLE', async () => {
    resetKhaltiClient();
    const { payment, order } = await khaltiOrder();
    expect(payment.paymentUrl).toBeNull();
    expect(payment.error.code).toBe('PAYMENT_GATEWAY_UNAVAILABLE');
    expect(await Order.exists({ _id: order._id })).toBeTruthy();
  });

  test('khaltiEnabled:false → new Khalti orders 400 PAYMENT_METHOD_UNAVAILABLE (cart kept)', async () => {
    const { agent: admin } = await adminAgent();
    await admin.put('/api/admin/settings').send({ khaltiEnabled: false });
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const res = await agent.post('/api/orders').send(orderBody({ paymentMethod: 'Khalti' }));
    expect([res.status, res.body.error?.code]).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    expect((await agent.get('/api/cart')).body.data.cart.items).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  test('can also mock via jest.spyOn(khaltiService, "initiate")', async () => {
    const spy = jest.spyOn(khaltiService, 'initiate').mockResolvedValue({ pidx: 'SPYPIDX', paymentUrl: 'https://test-pay.khalti.com/?pidx=SPYPIDX', expiresAt: null, expiresIn: 1800 });
    const { payment } = await khaltiOrder();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(payment.pidx).toBe('SPYPIDX');
  });
});

describe('POST /payments/khalti/initiate', () => {
  test('new attempt K2 with new pidx; previous pidx kept in attempts; Failed → Pending; expiresAt not extended', async () => {
    const { agent, order } = await khaltiOrder();
    await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: 'Failed' } });
    const res = await initiate(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.data.payment).toMatchObject({ method: 'Khalti', pidx: 'PIDX2abc', paymentUrl: 'https://test-pay.khalti.com/?pidx=PIDX2abc' });
    expect(calls.filter((c) => c.path === 'epayment/initiate/').at(-1).body.purchase_order_id).toBe(`${order.orderNumber}-K2`);
    const db = await Order.findById(order._id).lean();
    expect(db.khalti.pidx).toBe('PIDX2abc');
    expect(db.khalti.attempt).toBe(2);
    expect(db.khalti.attempts.map((a) => a.pidx)).toEqual(['PIDX1abc', 'PIDX2abc']);
    expect(db.paymentStatus).toBe('Pending');
    expect(db.expiresAt.getTime()).toBe(new Date(order.expiresAt).getTime());
  });

  test('RBAC / IDOR: anon 401, other customer 404, invalid id 400', async () => {
    const { order } = await khaltiOrder();
    expect((await request(app).post('/api/payments/khalti/initiate').send({ orderId: order._id })).status).toBe(401);
    const other = await customerAgent();
    const r = await initiate(other.agent, order._id);
    expect([r.status, r.body.error.code]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect((await initiate(other.agent, 'nope')).status).toBe(400);
    expect(calls.filter((c) => c.path === 'epayment/initiate/')).toHaveLength(1);
  });

  test('error precedence: INVALID_PAYMENT_METHOD → ORDER_ALREADY_PAID → ORDER_NOT_PAYABLE → ORDER_EXPIRED → PAYMENT_METHOD_UNAVAILABLE → 502', async () => {
    const product = await createProduct({ stock: 20 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const cod = (await agent.post('/api/orders').send(orderBody())).body.data.order;
    expect((await initiate(agent, cod._id)).body.error.code).toBe('INVALID_PAYMENT_METHOD');

    const { agent: a2, order } = await khaltiOrder();
    const { agent: admin } = await adminAgent();
    await admin.put('/api/admin/settings').send({ khaltiEnabled: false });
    const set = (s) => Order.updateOne({ _id: order._id }, { $set: s });

    await set({ isPaid: true, status: 'Cancelled', expiresAt: new Date(Date.now() - 1000) });
    expect((await initiate(a2, order._id)).body.error.code).toBe('ORDER_ALREADY_PAID');
    await set({ isPaid: false });
    expect((await initiate(a2, order._id)).body.error.code).toBe('ORDER_NOT_PAYABLE');
    await set({ status: 'Pending' });
    const exp = await initiate(a2, order._id);
    expect([exp.status, exp.body.error.code]).toEqual([410, 'ORDER_EXPIRED']);
    await set({ expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
    const dis = await initiate(a2, order._id);
    expect([dis.status, dis.body.error.code]).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    await admin.put('/api/admin/settings').send({ khaltiEnabled: true });
    initiateResponse = { status: 503, data: {} };
    const before = await Order.findById(order._id).lean();
    const gw = await initiate(a2, order._id);
    expect([gw.status, gw.body.error.code]).toEqual([502, 'PAYMENT_GATEWAY_UNAVAILABLE']);
    const after = await Order.findById(order._id).lean();
    expect(after.khalti.attempts).toHaveLength(before.khalti.attempts.length);
  });
});

describe('POST /payments/khalti/verify', () => {
  test('Completed + amount match → paid once: stock & coupon once, transactionId, history, confirmation email; limited summary', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { order, payment, product } = await khaltiOrder({ coupon: 'WELCOME10' });
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    mailSpy.mockClear();
    const res = await verify(payment.pidx);
    expect(res.status).toBe(200);
    expect(res.body.data.alreadyProcessed).toBe(false);
    expect(res.body.data.order).toMatchObject({ _id: order._id, orderNumber: order.orderNumber, status: 'Pending', paymentStatus: 'Paid', isPaid: true, total: order.pricing.total });
    expect(res.body.data.order.paidAt).toBeTruthy();
    for (const k of ['items', 'fulfillment', 'customer', 'address', 'user', 'statusHistory', 'khalti']) expect(res.body.data.order).not.toHaveProperty(k);
    expect(JSON.stringify(res.body)).not.toMatch(/Baneshwor|@example\.com/);
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ isPaid: true, paymentStatus: 'Paid', paymentMethod: 'Khalti', stockDecremented: true, couponCounted: true, expiresAt: null });
    expect(db.khalti).toMatchObject({ transactionId: `TXN-${payment.pidx}`, lookupStatus: 'Completed' });
    expect(db.statusHistory.at(-1).note).toMatch(/Khalti/);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test('verify summary includes paymentMethod (contract §12A.3 / §12.5 summary shape)', async () => {
    const { order, payment } = await khaltiOrder();
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.body.data.order.paymentMethod).toBe('Khalti');
  });

  test('idempotent: second verify → alreadyProcessed:true, no lookup call, no second decrement', async () => {
    const { order, payment, product } = await khaltiOrder();
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    expect((await verify(payment.pidx)).status).toBe(200);
    const lookupsBefore = calls.filter((c) => c.path === 'epayment/lookup/').length;
    const again = await verify(payment.pidx);
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyProcessed).toBe(true);
    expect(calls.filter((c) => c.path === 'epayment/lookup/').length).toBe(lookupsBefore);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('a past attempt pidx that completed is found and pays the order', async () => {
    const { agent, order, payment } = await khaltiOrder();
    await initiate(agent, order._id); // current pidx now PIDX2abc
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(200);
    expect(res.body.data.order.isPaid).toBe(true);
  });

  test('amount mismatch → 400 PAYMENT_AMOUNT_MISMATCH, never paid, no stock change', async () => {
    const err = console.error;
    const { order, payment, product } = await khaltiOrder();
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100 - 100);
    const res = await verify(payment.pidx);
    expect([res.status, res.body.error.code]).toEqual([400, 'PAYMENT_AMOUNT_MISMATCH']);
    const db = await Order.findById(order._id).lean();
    expect(db.isPaid).toBe(false);
    expect((await Product.findById(product._id)).stock).toBe(10);
    expect(err).toHaveBeenCalled();
  });

  test.each([
    ['User canceled', 200],
    ['Expired', 200],
    ['User canceled', 400],
    ['Expired', 400],
  ])('%s (HTTP %i) → 402 PAYMENT_NOT_COMPLETE with {orderId,khaltiStatus,canPay}; paymentStatus Failed; order still payable', async (status, http) => {
    const { agent, order, payment } = await khaltiOrder();
    lookups[payment.pidx] = statusBody(payment.pidx, status, http, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(402);
    expect(res.body.error.code).toBe('PAYMENT_NOT_COMPLETE');
    expect(res.body.error.details[0]).toMatchObject({ orderId: order._id, khaltiStatus: status, canPay: true });
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ paymentStatus: 'Failed', status: 'Pending', isPaid: false });
    expect(db.khalti.lookupStatus).toBe(status);
    // "Try again" works
    const retry = await initiate(agent, order._id);
    expect(retry.status).toBe(200);
    expect((await Order.findById(order._id).lean()).paymentStatus).toBe('Pending');
  });

  test('cancelled after window passed → canPay:false', async () => {
    const { order, payment } = await khaltiOrder();
    await Order.updateOne({ _id: order._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    lookups[payment.pidx] = statusBody(payment.pidx, 'User canceled', 400);
    const res = await verify(payment.pidx);
    expect(res.body.error.details[0].canPay).toBe(false);
  });

  test.each(['Pending', 'Initiated'])('%s → 202 still processing, order unchanged', async (status) => {
    const { order, payment, product } = await khaltiOrder();
    lookups[payment.pidx] = statusBody(payment.pidx, status);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ khaltiStatus: status, message: 'Payment is still processing' });
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ isPaid: false, paymentStatus: 'Pending' });
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test.each(['Refunded', 'Partially Refunded'])('%s → 409 PAYMENT_REFUNDED, not paid', async (status) => {
    const { order, payment } = await khaltiOrder();
    lookups[payment.pidx] = statusBody(payment.pidx, status);
    const res = await verify(payment.pidx);
    expect([res.status, res.body.error.code]).toEqual([409, 'PAYMENT_REFUNDED']);
    expect(res.body.error.details[0].khaltiStatus).toBe(status);
    expect((await Order.findById(order._id).lean()).isPaid).toBe(false);
  });

  test('lookup 400 {detail:"Not found."}, 401, 5xx and transport timeout → 502, order unchanged', async () => {
    const { order, payment } = await khaltiOrder();
    for (const r of [{ status: 400, data: { detail: 'Not found.' } }, { status: 401, data: { detail: 'Invalid token.' } }, { status: 503, data: 'down' }]) {
      lookups[payment.pidx] = r;
      const res = await verify(payment.pidx);
      expect([res.status, res.body.error.code]).toEqual([502, 'PAYMENT_GATEWAY_UNAVAILABLE']);
    }
    lookups[payment.pidx] = () => {
      throw Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' });
    };
    const t = await verify(payment.pidx);
    expect([t.status, t.body.error.code]).toEqual([502, 'PAYMENT_GATEWAY_UNAVAILABLE']);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ isPaid: false, paymentStatus: 'Pending', status: 'Pending' });
  });

  test('unknown pidx → 404 ORDER_NOT_FOUND without calling Khalti; bad pidx shape → 400', async () => {
    const res = await verify('UNKNOWNpidx123');
    expect([res.status, res.body.error.code]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(calls).toHaveLength(0);
    expect((await verify('bad pidx!')).status).toBe(400);
    expect((await verify('x'.repeat(65))).status).toBe(400);
    expect((await request(app).post('/api/payments/khalti/verify').send({ pidx: { $ne: null } })).status).toBe(400);
  });

  test('late Completed after expiry job cancelled the order → 409 ORDER_EXPIRED, Refund Due, no stock/coupon effects', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { order, payment, product } = await khaltiOrder({ coupon: 'WELCOME10' });
    expect(await expireStaleEsewaOrders(new Date(Date.now() + 31 * 60 * 1000))).toBe(1);
    expect((await Order.findById(order._id).lean()).status).toBe('Cancelled');
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect([res.status, res.body.error.code]).toEqual([409, 'ORDER_EXPIRED']);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ status: 'Cancelled', isPaid: true, paymentStatus: 'Refund Due', paymentMethod: 'Khalti' });
    expect((await Product.findById(product._id)).stock).toBe(10);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(0);
  });

  test('Completed after switch-to-COD → flips back to Khalti/Paid; single stock decrement and coupon count', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { agent, order, payment, product } = await khaltiOrder({ coupon: 'WELCOME10' });
    const sw = await agent.post(`/api/orders/${order._id}/switch-to-cod`).send({});
    expect(sw.status).toBe(200);
    expect(sw.body.data.order.paymentMethod).toBe('COD');
    expect((await Product.findById(product._id)).stock).toBe(8);
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(200);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ paymentMethod: 'Khalti', isPaid: true, paymentStatus: 'Paid' });
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
  });

  test('concurrent verifies → exactly one stock decrement, one coupon count, one email', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { order, payment, product } = await khaltiOrder({ coupon: 'WELCOME10' });
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    mailSpy.mockClear();
    const rs = await Promise.all(Array.from({ length: 5 }, () => verify(payment.pidx)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(rs.filter((r) => r.body.data.alreadyProcessed === false)).toHaveLength(1);
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test('stock shortfall at verify → still paid, flagged stockShortfall, stock never negative', async () => {
    const { order, payment, product } = await khaltiOrder({ stock: 5, qty: 3 });
    await Product.updateOne({ _id: product._id }, { $set: { stock: 1 } });
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(200);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ isPaid: true, stockShortfall: true });
    expect((await Product.findById(product._id)).stock).toBe(1);
  });

  test('khaltiEnabled:false does NOT block verify (a customer who paid is never blocked)', async () => {
    const { order, payment } = await khaltiOrder();
    const { agent: admin } = await adminAgent();
    await admin.put('/api/admin/settings').send({ khaltiEnabled: false });
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    const res = await verify(payment.pidx);
    expect(res.status).toBe(200);
    expect(res.body.data.order.isPaid).toBe(true);
  });

  test('lookup spy works too (jest.spyOn(khaltiService, "lookup"))', async () => {
    const { order, payment } = await khaltiOrder();
    const spy = jest.spyOn(khaltiService, 'lookup').mockResolvedValue({ pidx: payment.pidx, status: 'Completed', totalAmount: order.pricing.total * 100, transactionId: 'T1', fee: 0, refunded: false });
    expect((await verify(payment.pidx)).status).toBe(200);
    expect(spy).toHaveBeenCalledWith(payment.pidx);
  });
});

describe('Khalti treated like eSewa elsewhere', () => {
  test('expiry job cancels unpaid expired Khalti orders (not paid ones, not COD)', async () => {
    const a = await khaltiOrder();
    const b = await khaltiOrder();
    lookups[b.payment.pidx] = completed(b.payment.pidx, b.order.pricing.total * 100);
    await verify(b.payment.pidx);
    const n = await expireStaleEsewaOrders(new Date(Date.now() + 31 * 60 * 1000));
    expect(n).toBe(1);
    expect((await Order.findById(a.order._id).lean()).status).toBe('Cancelled');
    expect((await Order.findById(b.order._id).lean()).status).toBe('Pending');
  });

  test('admin cannot Confirm an unpaid Khalti order (PAYMENT_REQUIRED); can after payment', async () => {
    const { order, payment } = await khaltiOrder();
    const { agent: admin } = await adminAgent();
    const r = await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'Confirmed' });
    expect([r.status, r.body.error.code]).toEqual([409, 'PAYMENT_REQUIRED']);
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    await verify(payment.pidx);
    expect((await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'Confirmed' })).status).toBe(200);
  });

  test('admin cancel of a paid Khalti order → Refund Due; mark-refunded works', async () => {
    const { order, payment } = await khaltiOrder();
    lookups[payment.pidx] = completed(payment.pidx, order.pricing.total * 100);
    await verify(payment.pidx);
    const { agent: admin } = await adminAgent();
    const c = await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'Cancelled', note: 'QA' });
    expect(c.status).toBe(200);
    expect(c.body.data.order.paymentStatus).toBe('Refund Due');
    const rf = await admin.patch(`/api/admin/orders/${order._id}/mark-refunded`).send({ note: 'refunded via Khalti merchant panel' });
    expect(rf.status).toBe(200);
    expect(rf.body.data.order.paymentStatus).toBe('Refunded');
  });

  test('canPay on order detail; admin filter paymentMethod=Khalti; stats paymentBreakdown has Khalti', async () => {
    const { agent, order } = await khaltiOrder();
    const d = await agent.get(`/api/orders/${order._id}`);
    expect(d.body.data.order.canPay).toBe(true);
    const { agent: admin } = await adminAgent();
    const list = await admin.get('/api/admin/orders?paymentMethod=Khalti');
    expect(list.status).toBe(200);
    expect(list.body.data.map((o) => o._id)).toContain(order._id);
    const stats = await admin.get('/api/admin/stats');
    expect(stats.body.data.paymentBreakdown).toHaveProperty('Khalti');
  });

  test('eSewa initiate on a Khalti order → 400 INVALID_PAYMENT_METHOD', async () => {
    const { agent, order } = await khaltiOrder();
    const r = await agent.post('/api/payments/esewa/initiate').send({ orderId: order._id });
    expect([r.status, r.body.error.code]).toEqual([400, 'INVALID_PAYMENT_METHOD']);
  });
});

describe('settings v1.3: khaltiEnabled + onlinePaymentWindowMinutes', () => {
  test('public settings expose khaltiEnabled and onlinePaymentWindowMinutes, not the old key', async () => {
    const s = (await request(app).get('/api/settings')).body.data.settings;
    expect(s).toMatchObject({ khaltiEnabled: true, onlinePaymentWindowMinutes: 30 });
    expect(s).not.toHaveProperty('esewaPaymentWindowMinutes');
  });

  test('migration: a stored doc with only esewaPaymentWindowMinutes is read as onlinePaymentWindowMinutes and the old field is unset', async () => {
    await getSettings();
    await StoreSettings.collection.updateOne({ key: 'default' }, { $set: { esewaPaymentWindowMinutes: 45 }, $unset: { onlinePaymentWindowMinutes: 1 } });
    invalidateSettingsCache();
    const s = (await request(app).get('/api/settings')).body.data.settings;
    expect(s.onlinePaymentWindowMinutes).toBe(45);
    expect(s).not.toHaveProperty('esewaPaymentWindowMinutes');
    const raw = await StoreSettings.collection.findOne({ key: 'default' });
    expect(raw.onlinePaymentWindowMinutes).toBe(45);
    expect(raw).not.toHaveProperty('esewaPaymentWindowMinutes');
    // the migrated window is used for new Khalti orders
    const { order } = await khaltiOrder();
    const mins = (new Date(order.expiresAt).getTime() - Date.now()) / 60000;
    expect(mins).toBeGreaterThan(44);
    expect(mins).toBeLessThanOrEqual(45.1);
  });

  test('PUT onlinePaymentWindowMinutes (10–120) applies to Khalti orders; legacy esewaPaymentWindowMinutes alias maps to it', async () => {
    const { agent: admin } = await adminAgent();
    expect((await admin.put('/api/admin/settings').send({ onlinePaymentWindowMinutes: 9 })).status).toBe(400);
    expect((await admin.put('/api/admin/settings').send({ onlinePaymentWindowMinutes: 121 })).status).toBe(400);
    const ok = await admin.put('/api/admin/settings').send({ onlinePaymentWindowMinutes: 15 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.settings.onlinePaymentWindowMinutes).toBe(15);
    const { order } = await khaltiOrder();
    expect((new Date(order.expiresAt).getTime() - Date.now()) / 60000).toBeLessThanOrEqual(15.1);
    const alias = await admin.put('/api/admin/settings').send({ esewaPaymentWindowMinutes: 40 });
    expect(alias.status).toBe(200);
    expect(alias.body.data.settings.onlinePaymentWindowMinutes).toBe(40);
    expect(alias.body.data.settings).not.toHaveProperty('esewaPaymentWindowMinutes');
  });
});
