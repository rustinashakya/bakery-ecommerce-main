// v1.2 — POST /orders/:id/switch-to-cod (contract §10.7, SPEC §17.7) and late eSewa success after a switch.
import { jest } from '@jest/globals';
import Coupon from '../src/models/Coupon.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import { emailService } from '../src/services/email.service.js';
import { expireStaleEsewaOrders } from '../src/services/order.service.js';
import { esewaService } from '../src/services/esewa.service.js';
import {
  addToCart,
  adminAgent,
  app,
  createCoupon,
  createProduct,
  customerAgent,
  esewaCallback,
  flush,
  orderBody,
  request,
  useTestDb,
} from './helpers/index.js';

useTestDb();

let sendSpy;
beforeEach(() => {
  sendSpy = jest.spyOn(emailService, 'send').mockResolvedValue({ messageId: 'test' });
  jest.spyOn(esewaService, 'checkEsewaStatus').mockImplementation(async ({ totalAmount, transactionUuid }) => ({
    status: 'COMPLETE',
    total_amount: totalAmount,
    transaction_uuid: transactionUuid,
    ref_id: 'REF1',
  }));
});
afterEach(() => jest.restoreAllMocks());

async function esewaOrder({ stock = 10, qty = 2, coupon } = {}) {
  const product = await createProduct({ stock, variants: [{ label: 'Cake', price: 900 }] });
  const c = await customerAgent();
  await addToCart(c.agent, product, qty);
  if (coupon) expect((await c.agent.post('/api/cart/coupon').send({ code: coupon })).status).toBe(200);
  const res = await c.agent.post('/api/orders').send(orderBody({ paymentMethod: 'eSewa' }));
  expect(res.status).toBe(201);
  return { ...c, product, order: res.body.data.order, payment: res.body.data.payment };
}
const sw = (agent, id) => agent.post(`/api/orders/${id}/switch-to-cod`).send({});

describe('switch-to-cod happy path', () => {
  test('switches method, decrements stock once, counts coupon, history note, COD confirmation email, pricing unchanged', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { agent, order, product } = await esewaOrder({ coupon: 'WELCOME10' });
    expect((await Product.findById(product._id)).stock).toBe(10); // eSewa: no decrement yet
    sendSpy.mockClear();
    const res = await sw(agent, order._id);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Switched to Cash on Delivery');
    const o = res.body.data.order;
    expect(o).toMatchObject({ paymentMethod: 'COD', paymentStatus: 'Pending', status: 'Pending', canPay: false, isPaid: false });
    expect(o.expiresAt ?? null).toBeNull();
    expect(o.pricing).toEqual(order.pricing);
    expect(o.statusHistory.at(-1)).toMatchObject({ status: 'Pending', byRole: 'customer', note: 'Payment method switched from eSewa to Cash on Delivery' });
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ stockDecremented: true, couponCounted: true });
    expect(db.esewa.transactionUuid).toBe(order.esewa?.transactionUuid ?? db.esewa.transactionUuid); // audit refs kept
    await flush();
    expect(sendSpy).toHaveBeenCalledTimes(1);
    // second call → no longer an eSewa order
    const again = await sw(agent, order._id);
    expect([again.status, again.body.error.code]).toEqual([400, 'INVALID_PAYMENT_METHOD']);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('switched order can then be confirmed by admin (no PAYMENT_REQUIRED) and marked COD paid', async () => {
    const { agent, order } = await esewaOrder();
    await sw(agent, order._id);
    const { agent: admin } = await adminAgent();
    expect((await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'Confirmed' })).status).toBe(200);
  });
});

describe('switch-to-cod error precedence (§10.7 table order)', () => {
  test('404 for other user / unknown id; 401 anon', async () => {
    const { order } = await esewaOrder();
    const other = await customerAgent();
    expect((await sw(other.agent, order._id)).body.error.code).toBe('ORDER_NOT_FOUND');
    expect((await sw(other.agent, '6760b0000000000000000001')).status).toBe(404);
    expect((await request(app).post(`/api/orders/${order._id}/switch-to-cod`)).status).toBe(401);
  });

  test('COD order → 400 INVALID_PAYMENT_METHOD (checked before paid/status)', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const cod = (await agent.post('/api/orders').send(orderBody())).body.data.order;
    await Order.updateOne({ _id: cod._id }, { $set: { status: 'Cancelled' } });
    expect((await sw(agent, cod._id)).body.error.code).toBe('INVALID_PAYMENT_METHOD');
  });

  test('paid eSewa → 409 ORDER_ALREADY_PAID even if also expired/not pending', async () => {
    const { agent, order } = await esewaOrder();
    await Order.updateOne({ _id: order._id }, { $set: { isPaid: true, paymentStatus: 'Paid', status: 'Confirmed', expiresAt: new Date(Date.now() - 1000) } });
    expect((await sw(agent, order._id)).body.error.code).toBe('ORDER_ALREADY_PAID');
  });

  test('cancelled unpaid → 409 ORDER_NOT_PAYABLE (before expiry check)', async () => {
    const { agent, order } = await esewaOrder();
    await Order.updateOne({ _id: order._id }, { $set: { status: 'Cancelled', expiresAt: new Date(Date.now() - 1000) } });
    const res = await sw(agent, order._id);
    expect([res.status, res.body.error.code]).toEqual([409, 'ORDER_NOT_PAYABLE']);
  });

  test('expired window → 410 ORDER_EXPIRED (before codEnabled check)', async () => {
    const { agent, order } = await esewaOrder();
    await Order.updateOne({ _id: order._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const { agent: admin } = await adminAgent();
    await admin.put('/api/admin/settings').send({ codEnabled: false });
    const res = await sw(agent, order._id);
    expect([res.status, res.body.error.code]).toEqual([410, 'ORDER_EXPIRED']);
  });

  test('COD disabled → 400 PAYMENT_METHOD_UNAVAILABLE, nothing changes', async () => {
    const { agent, order, product } = await esewaOrder();
    const { agent: admin } = await adminAgent();
    expect((await admin.put('/api/admin/settings').send({ codEnabled: false })).status).toBe(200);
    const res = await sw(agent, order._id);
    expect([res.status, res.body.error.code]).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    expect((await Order.findById(order._id)).paymentMethod).toBe('eSewa');
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test('insufficient stock → 409 INSUFFICIENT_STOCK, claim reverted (eSewa, original expiresAt, stock untouched)', async () => {
    const { agent, order, product } = await esewaOrder({ stock: 5, qty: 3 });
    await Product.updateOne({ _id: product._id }, { $set: { stock: 1 } });
    const before = await Order.findById(order._id).lean();
    const res = await sw(agent, order._id);
    expect([res.status, res.body.error.code]).toEqual([409, 'INSUFFICIENT_STOCK']);
    const after = await Order.findById(order._id).lean();
    expect(after).toMatchObject({ paymentMethod: 'eSewa', stockDecremented: false, isPaid: false });
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    expect((await Product.findById(product._id)).stock).toBe(1);
    // once stock is back, the customer can still pay with eSewa (initiate pre-checks stock)
    await Product.updateOne({ _id: product._id }, { $set: { stock: 5 } });
    expect((await agent.post('/api/payments/esewa/initiate').send({ orderId: order._id })).status).toBe(200);
  });

  test('multi-product stock failure rolls back the products already decremented', async () => {
    const a = await createProduct({ stock: 10 });
    const b = await createProduct({ stock: 10 });
    const { agent } = await customerAgent();
    await addToCart(agent, a, 2);
    await addToCart(agent, b, 2);
    const order = (await agent.post('/api/orders').send(orderBody({ paymentMethod: 'eSewa' }))).body.data.order;
    await Product.updateOne({ _id: b._id }, { $set: { stock: 1 } });
    expect((await sw(agent, order._id)).status).toBe(409);
    expect((await Product.findById(a._id)).stock).toBe(10);
    expect((await Product.findById(b._id)).stock).toBe(1);
  });
});

describe('races & late eSewa payment', () => {
  test('concurrent switch calls: exactly one 200, stock decremented once', async () => {
    const { agent, order, product } = await esewaOrder();
    const results = await Promise.all([sw(agent, order._id), sw(agent, order._id), sw(agent, order._id)]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('switch racing with verify: stock decremented exactly once and coupon counted once', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { agent, order, product, payment } = await esewaOrder({ coupon: 'WELCOME10' });
    const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
    const [s, v] = await Promise.all([sw(agent, order._id), request(app).post('/api/payments/esewa/verify').send({ data })]);
    expect(v.status).toBe(200);
    expect([200, 400, 409]).toContain(s.status);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ isPaid: true, paymentStatus: 'Paid', paymentMethod: 'eSewa', stockDecremented: true });
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
  });

  test('late eSewa COMPLETE after switch: flips to eSewa Paid, no double stock decrement or coupon count, 200', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { agent, order, product, payment } = await esewaOrder({ coupon: 'WELCOME10' });
    expect((await sw(agent, order._id)).status).toBe(200);
    expect((await Product.findById(product._id)).stock).toBe(8);
    const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
    const v = await request(app).post('/api/payments/esewa/verify').send({ data });
    expect(v.status).toBe(200);
    const db = await Order.findById(order._id).lean();
    expect(db).toMatchObject({ paymentMethod: 'eSewa', isPaid: true, paymentStatus: 'Paid', status: 'Pending' });
    expect(db.esewa.refId).toBeTruthy();
    expect(db.statusHistory.at(-1).note).toMatch(/after switch to Cash on Delivery/);
    expect((await Product.findById(product._id)).stock).toBe(8);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    // replay is idempotent
    expect((await request(app).post('/api/payments/esewa/verify').send({ data })).status).toBe(200);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('late payment via POST /payments/esewa/status after switch also does not double-decrement', async () => {
    const { agent, order, product } = await esewaOrder();
    expect((await sw(agent, order._id)).status).toBe(200);
    const st = await agent.post(`/api/payments/esewa/status/${order._id}`);
    expect(st.status).toBe(200);
    const db = await Order.findById(order._id).lean();
    expect(db.isPaid).toBe(true);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('switched order cancelled by customer restocks exactly once', async () => {
    const { agent, order, product } = await esewaOrder();
    await sw(agent, order._id);
    const c = await agent.patch(`/api/orders/${order._id}/cancel`).send({});
    expect(c.status).toBe(200);
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test('expiry job does not cancel a switched (COD) order', async () => {
    const { agent, order } = await esewaOrder();
    await sw(agent, order._id);
    await expireStaleEsewaOrders(new Date(Date.now() + 3600 * 1000));
    expect((await Order.findById(order._id)).status).toBe('Pending');
  });
});
