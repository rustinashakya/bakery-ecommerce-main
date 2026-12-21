import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import Cart from '../src/models/Cart.js';
import Coupon from '../src/models/Coupon.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import { emailService } from '../src/services/email.service.js';
import { addDays, todayNpt } from '../src/utils/time.js';
import {
  ADDRESS, addToCart, adminAgent, createCoupon, createProduct, customerAgent, flush, futureDate, orderBody, placeOrder, useTestDb,
} from './helpers/index.js';

useTestDb();
let mailSpy;
beforeEach(() => {
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

describe('COD order creation', () => {
  test('201, stock decremented atomically, cart cleared, server pricing, confirmation email', async () => {
    const product = await createProduct({ stock: 10, variants: [{ label: 'Cake', price: 1000 }] });
    const { agent, user } = await customerAgent();
    const res = await placeOrder(agent, product, 3, { total: 1, pricing: { total: 1 }, items: [{ unitPrice: 1 }] });
    expect(res.status).toBe(201);
    const { order, payment } = res.body.data;
    expect(payment).toBeNull();
    expect(order).toMatchObject({ status: 'Pending', paymentMethod: 'COD', paymentStatus: 'Pending', isPaid: false, canCancel: true });
    expect(order.pricing).toMatchObject({ subtotal: 3000, tax: 390, deliveryFee: 0, total: 3390 });
    expect(order.orderNumber).toMatch(/^BK-\d{6}-[A-Z2-9]{5}$/);
    expect(order.statusHistory[0]).toMatchObject({ status: 'Pending', byRole: 'customer', note: 'Order placed' });
    const p = await Product.findById(product._id);
    expect(p.stock).toBe(7);
    expect(p.soldCount).toBe(3);
    expect((await Cart.findOne({ user: user._id })).items).toHaveLength(0);
    await flush();
    expect(mailSpy).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }));
  });

  test('delivery with inline address snapshots it; with saved addressId works', async () => {
    const product = await createProduct({ variants: [{ label: 'Cake', price: 1000 }] });
    const { agent } = await customerAgent();
    const r1 = await placeOrder(agent, product, 1, { fulfillmentType: 'delivery' });
    expect(r1.status).toBe(201);
    expect(r1.body.data.order.fulfillment.address).toMatchObject({ city: 'Kathmandu', street: ADDRESS.street });
    expect(r1.body.data.order.pricing.deliveryFee).toBe(150);

    const saved = await agent.post('/api/auth/addresses').send(ADDRESS);
    const r2 = await placeOrder(agent, product, 1, { fulfillmentType: 'delivery', addressId: saved.body.data.addresses[0]._id });
    expect(r2.status).toBe(201);
  });

  test('delivery with both / neither address → 400', async () => {
    const product = await createProduct({ variants: [{ label: 'Cake', price: 1000 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const neither = await agent.post('/api/orders').send({ ...orderBody({ fulfillmentType: 'delivery' }), address: undefined });
    expect(neither.status).toBe(400);
    const both = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery', address: ADDRESS, addressId: '6760a1f2c3b4d5e6f7a8b9d1' }));
    expect(both.status).toBe(400);
  });

  test('delivery below Rs. 500 → 400 MIN_ORDER_NOT_MET (stock untouched)', async () => {
    const product = await createProduct({ stock: 10 });
    const { agent } = await customerAgent();
    const res = await placeOrder(agent, product, 2, { fulfillmentType: 'delivery' }); // 300
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MIN_ORDER_NOT_MET');
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test('empty cart → 400 EMPTY_CART', async () => {
    const { agent } = await customerAgent();
    const res = await agent.post('/api/orders').send(orderBody());
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('EMPTY_CART');
  });

  test('insufficient stock at placement → 409 INSUFFICIENT_STOCK with details; no order; rollback of other items', async () => {
    const a = await createProduct({ stock: 10 });
    const b = await createProduct({ stock: 5 });
    const { agent } = await customerAgent();
    await addToCart(agent, a, 2);
    await addToCart(agent, b, 3);
    await Product.updateOne({ _id: b._id }, { stock: 1 }); // stock dropped after carting
    const res = await agent.post('/api/orders').send(orderBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.details[0]).toMatchObject({ productId: String(b._id), requested: 3, available: 1 });
    expect((await Product.findById(a._id)).stock).toBe(10);
    expect(await Order.countDocuments()).toBe(0);
  });

  test('product deactivated while in cart → 409 CART_CHANGED', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await Product.updateOne({ _id: product._id }, { isActive: false });
    const res = await agent.post('/api/orders').send(orderBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CART_CHANGED');
  });

  test('concurrent COD orders for the last units never oversell', async () => {
    const product = await createProduct({ stock: 3 });
    const customers = await Promise.all(Array.from({ length: 6 }, () => customerAgent()));
    for (const c of customers) {
      // eslint-disable-next-line no-await-in-loop
      await addToCart(c.agent, product, 1);
    }
    const results = await Promise.all(customers.map((c) => c.agent.post('/api/orders').send(orderBody())));
    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 409);
    expect(created).toHaveLength(3);
    expect(rejected).toHaveLength(3);
    rejected.forEach((r) => expect(r.body.error.code).toBe('INSUFFICIENT_STOCK'));
    const p = await Product.findById(product._id);
    expect(p.stock).toBe(0);
    expect(p.soldCount).toBe(3);
  });

  test('concurrent orders where each wants 2 of 3 units → only one succeeds', async () => {
    const product = await createProduct({ stock: 3 });
    const customers = await Promise.all(Array.from({ length: 4 }, () => customerAgent()));
    for (const c of customers) {
      // eslint-disable-next-line no-await-in-loop
      await addToCart(c.agent, product, 2);
    }
    const results = await Promise.all(customers.map((c) => c.agent.post('/api/orders').send(orderBody())));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await Product.findById(product._id)).stock).toBe(1);
  });

  test('COD coupon usage counted at placement; usage limit race → 400 COUPON_USAGE_LIMIT with stock rollback', async () => {
    await createCoupon({ code: 'ONCE10', maxUses: 1 });
    const product = await createProduct({ stock: 10 });
    const a = await customerAgent();
    const b = await customerAgent();
    for (const c of [a, b]) {
      // eslint-disable-next-line no-await-in-loop
      await addToCart(c.agent, product, 1);
      // eslint-disable-next-line no-await-in-loop
      expect((await c.agent.post('/api/cart/coupon').send({ code: 'ONCE10' })).status).toBe(200);
    }
    const r1 = await a.agent.post('/api/orders').send(orderBody());
    expect(r1.status).toBe(201);
    expect(r1.body.data.order.pricing.couponCode).toBe('ONCE10');
    expect((await Coupon.findOne({ code: 'ONCE10' })).usedCount).toBe(1);
    const r2 = await b.agent.post('/api/orders').send(orderBody());
    expect(r2.status).toBe(400);
    expect(r2.body.error.code).toBe('COUPON_USAGE_LIMIT');
    expect((await Product.findById(product._id)).stock).toBe(9);
  });
});

describe('lead time / slot validation', () => {
  test('date in the past → 400 DATE_OUT_OF_RANGE; > today+14 → 400', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const past = await agent.post('/api/orders').send(orderBody({ scheduledDate: addDays(todayNpt(), -1) }));
    expect(past.status).toBe(400);
    expect(past.body.error.code).toBe('DATE_OUT_OF_RANGE');
    const far = await agent.post('/api/orders').send(orderBody({ scheduledDate: addDays(todayNpt(), 15) }));
    expect(far.status).toBe(400);
    expect(far.body.error.code).toBe('DATE_OUT_OF_RANGE');
    expect((await agent.post('/api/orders').send(orderBody({ scheduledDate: addDays(todayNpt(), 14) }))).status).toBe(201);
  });

  test('48h custom cake for a slot tomorrow → 400 LEAD_TIME_VIOLATION', async () => {
    const cake = await createProduct({ leadTimeHours: 48, variants: [{ label: '1kg', price: 1500 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, cake, 1);
    const res = await agent.post('/api/orders').send(orderBody({ scheduledDate: addDays(todayNpt(), 1), timeSlot: '08:00-10:00' }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LEAD_TIME_VIOLATION');
  });

  test('invalid slot for type / bad date format / impossible date → 400 VALIDATION_ERROR', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    for (const o of [
      { fulfillmentType: 'delivery', address: ADDRESS, timeSlot: '08:00-10:00' },
      { scheduledDate: '17-12-2026' },
      { scheduledDate: '2026-02-30' },
      { paymentMethod: 'Bitcoin' },
      { timeSlot: '03:00-05:00' },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const r = await agent.post('/api/orders').send(orderBody(o));
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('slot capacity 10 → 11th order 409 SLOT_UNAVAILABLE', async () => {
    const product = await createProduct({ stock: 100 });
    const date = futureDate(5);
    const { user } = await customerAgent();
    const docs = Array.from({ length: 10 }, (_, i) => ({
      orderNumber: `BK-000000-CAP${String.fromCharCode(65 + i)}`, user: user._id, customer: { name: 'x', email: 'x@x.com' },
      items: [{ product: product._id, name: 'p', slug: 'p', variantId: product.variants[0]._id, variantLabel: 'S', unitPrice: 150, quantity: 1, lineTotal: 150 }],
      fulfillment: { type: 'pickup', scheduledDate: date, timeSlot: '10:00-12:00' },
      pricing: { subtotal: 150, discount: 0, tax: 20, deliveryFee: 0, total: 170 }, paymentMethod: 'COD',
    }));
    await Order.insertMany(docs);
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const res = await agent.post('/api/orders').send(orderBody({ scheduledDate: date }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
  });

  test('GET /orders/slots reflects lead time; empty cart → 400', async () => {
    const cake = await createProduct({ leadTimeHours: 48 });
    const { agent } = await customerAgent();
    expect((await agent.get('/api/orders/slots?fulfillmentType=pickup')).body.error.code).toBe('EMPTY_CART');
    await addToCart(agent, cake, 1);
    const res = await agent.get('/api/orders/slots?fulfillmentType=pickup');
    expect(res.status).toBe(200);
    expect(res.body.data.leadTimeHours).toBe(48);
    const today = res.body.data.dates[0];
    expect(today.available).toBe(false);
    expect(res.body.data.dates).toHaveLength(15);
    expect(res.body.data.earliestAvailable.date >= addDays(todayNpt(), 2)).toBe(true);
  });
});

describe('cancellation & state machine', () => {
  test('customer cancel while Pending: restocks, releases coupon, history byRole customer, email', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const product = await createProduct({ stock: 10 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 4);
    await agent.post('/api/cart/coupon').send({ code: 'WELCOME10' });
    const placed = await agent.post('/api/orders').send(orderBody());
    expect(placed.status).toBe(201);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
    expect((await Product.findById(product._id)).stock).toBe(6);
    mailSpy.mockClear();

    const res = await agent.patch(`/api/orders/${placed.body.data.order._id}/cancel`).send({ reason: 'Changed my plans' });
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({ status: 'Cancelled', cancelReason: 'Changed my plans', canCancel: false });
    expect(res.body.data.order.statusHistory.at(-1)).toMatchObject({ status: 'Cancelled', byRole: 'customer' });
    const p = await Product.findById(product._id);
    expect(p.stock).toBe(10);
    expect(p.soldCount).toBe(0);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(0);
    await flush();
    expect(mailSpy).toHaveBeenCalled();

    const again = await agent.patch(`/api/orders/${placed.body.data.order._id}/cancel`).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
    expect((await Product.findById(product._id)).stock).toBe(10); // no double restock
  });

  test('double cancel in parallel restocks exactly once', async () => {
    const product = await createProduct({ stock: 10 });
    const { agent } = await customerAgent();
    const placed = await placeOrder(agent, product, 3);
    const id = placed.body.data.order._id;
    const rs = await Promise.all([1, 2, 3].map(() => agent.patch(`/api/orders/${id}/cancel`).send({})));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await Product.findById(product._id)).stock).toBe(10);
  });

  test('customer cannot cancel once Confirmed (409 ORDER_NOT_CANCELLABLE)', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const placed = await placeOrder(agent, product, 1);
    const { agent: admin } = await adminAgent();
    const id = placed.body.data.order._id;
    expect((await admin.patch(`/api/admin/orders/${id}/status`).send({ status: 'Confirmed' })).status).toBe(200);
    const res = await agent.patch(`/api/orders/${id}/cancel`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  test('pickup happy path Pending→Confirmed→Baking→Ready for Pickup→Delivered; terminal after', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const id = (await placeOrder(agent, product, 1)).body.data.order._id;
    const { agent: admin } = await adminAgent();
    for (const s of ['Confirmed', 'Baking', 'Ready for Pickup', 'Delivered']) {
      // eslint-disable-next-line no-await-in-loop
      const r = await admin.patch(`/api/admin/orders/${id}/status`).send({ status: s });
      expect(r.status).toBe(200);
      expect(r.body.data.order.status).toBe(s);
    }
    const o = await Order.findById(id);
    expect(o.deliveredAt).not.toBeNull();
    for (const s of ['Baking', 'Cancelled', 'Pending']) {
      // eslint-disable-next-line no-await-in-loop
      const r = await admin.patch(`/api/admin/orders/${id}/status`).send({ status: s });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    }
  });

  test.each([
    ['skip Pending→Baking', ['Baking']],
    ['same status', ['Pending']],
    ['pickup order cannot go Out for Delivery', ['Confirmed', 'Baking', 'Out for Delivery']],
    ['Pending→Delivered', ['Delivered']],
  ])('invalid transition: %s → 409', async (_n, path) => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const id = (await placeOrder(agent, product, 1)).body.data.order._id;
    const { agent: admin } = await adminAgent();
    let last;
    for (const s of path) {
      // eslint-disable-next-line no-await-in-loop
      last = await admin.patch(`/api/admin/orders/${id}/status`).send({ status: s });
    }
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  test('admin cancel from Baking restocks; unpaid eSewa cannot be Confirmed (409 PAYMENT_REQUIRED)', async () => {
    const product = await createProduct({ stock: 10 });
    const { agent } = await customerAgent();
    const id = (await placeOrder(agent, product, 2)).body.data.order._id;
    const { agent: admin } = await adminAgent();
    await admin.patch(`/api/admin/orders/${id}/status`).send({ status: 'Confirmed' });
    await admin.patch(`/api/admin/orders/${id}/status`).send({ status: 'Baking' });
    const c = await admin.patch(`/api/admin/orders/${id}/status`).send({ status: 'Cancelled', note: 'Oven broke' });
    expect(c.status).toBe(200);
    expect(c.body.data.order.cancelReason).toBe('Oven broke');
    expect((await Product.findById(product._id)).stock).toBe(10);

    const e = await placeOrder(agent, product, 1, { paymentMethod: 'eSewa' });
    const r = await admin.patch(`/api/admin/orders/${e.body.data.order._id}/status`).send({ status: 'Confirmed' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PAYMENT_REQUIRED');
  });

  test('COD mark-paid then cancel → Refund Due → mark-refunded', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const id = (await placeOrder(agent, product, 1)).body.data.order._id;
    const { agent: admin } = await adminAgent();
    expect((await admin.patch(`/api/admin/orders/${id}/mark-refunded`).send({})).body.error.code).toBe('REFUND_NOT_DUE');
    const paid = await admin.patch(`/api/admin/orders/${id}/mark-paid`);
    expect(paid.status).toBe(200);
    expect(paid.body.data.order).toMatchObject({ isPaid: true, paymentStatus: 'Paid', status: 'Pending' });
    expect((await admin.patch(`/api/admin/orders/${id}/mark-paid`)).body.error.code).toBe('ORDER_ALREADY_PAID');
    const cancel = await agent.patch(`/api/orders/${id}/cancel`).send({});
    expect(cancel.body.data.order.paymentStatus).toBe('Refund Due');
    const ref = await admin.patch(`/api/admin/orders/${id}/mark-refunded`).send({ note: 'Cash returned' });
    expect(ref.status).toBe(200);
    expect(ref.body.data.order.paymentStatus).toBe('Refunded');
  });
});

describe('reorder', () => {
  test('re-adds lines with current prices, skips unavailable products', async () => {
    const a = await createProduct({ variants: [{ label: 'S', price: 150 }] });
    const b = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, a, 2);
    await addToCart(agent, b, 1);
    const id = (await agent.post('/api/orders').send(orderBody())).body.data.order._id;
    await Product.updateOne({ _id: a._id, 'variants._id': a.variants[0]._id }, { $set: { 'variants.$.price': 175 } });
    await Product.updateOne({ _id: b._id }, { isActive: false });
    const res = await agent.post(`/api/orders/${id}/reorder`);
    expect(res.status).toBe(200);
    expect(res.body.data.cart.items).toHaveLength(1);
    expect(res.body.data.cart.items[0].unitPrice).toBe(175);
    expect(res.body.data.skipped[0].reason).toBe('PRODUCT_UNAVAILABLE');
  });
});

describe('regression — pricing.taxableAmount on orders', () => {
  test('present on create, detail, and admin detail; equals subtotal − discount', async () => {
    await createCoupon({ code: 'WELCOME10' });
    const product = await createProduct({ variants: [{ label: 'Cake', price: 1800 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await agent.post('/api/cart/coupon').send({ code: 'WELCOME10' });
    const res = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery' }));
    expect(res.status).toBe(201);
    expect(res.body.data.order.pricing).toMatchObject({ subtotal: 1800, discount: 180, taxableAmount: 1620, tax: 211, deliveryFee: 150, total: 1981 });
    const id = res.body.data.order._id;
    expect((await agent.get(`/api/orders/${id}`)).body.data.order.pricing.taxableAmount).toBe(1620);
    const { agent: admin } = await adminAgent();
    expect((await admin.get(`/api/orders/${id}`)).body.data.order.pricing.taxableAmount).toBe(1620);
  });

  test('eSewa order: form amount equals pricing.taxableAmount', async () => {
    const product = await createProduct({ variants: [{ label: 'Cake', price: 1000 }] });
    const { agent } = await customerAgent();
    const res = await placeOrder(agent, product, 1, { paymentMethod: 'eSewa' });
    expect(res.body.data.order.pricing.taxableAmount).toBe(1000);
    expect(res.body.data.payment.fields.amount).toBe('1000');
  });
});
