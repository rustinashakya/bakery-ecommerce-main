import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import env from '../src/config/env.js';
import Coupon from '../src/models/Coupon.js';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import { emailService } from '../src/services/email.service.js';
import { esewaService } from '../src/services/esewa.service.js';
import { expireStaleEsewaOrders } from '../src/services/order.service.js';
import {
  addToCart, app, createCoupon, createProduct, customerAgent, esewaCallback, flush, orderBody, placeOrder, request, useTestDb,
} from './helpers/index.js';

useTestDb();

let statusSpy;
let mailSpy;
const COMPLETE = (args) => ({ product_code: args.productCode, transaction_uuid: args.transactionUuid, total_amount: Number(args.totalAmount), status: 'COMPLETE', ref_id: '0001TS9' });

beforeEach(() => {
  statusSpy = jest.spyOn(esewaService, 'checkEsewaStatus').mockImplementation(async (args) => COMPLETE(args));
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

/** Customer with an unpaid eSewa order for `qty` × product (stock 10). */
async function esewaOrder({ qty = 2, stock = 10, price = 900, coupon } = {}) {
  const product = await createProduct({ stock, variants: [{ label: '1kg', price }] });
  const c = await customerAgent();
  await addToCart(c.agent, product, qty);
  if (coupon) expect((await c.agent.post('/api/cart/coupon').send({ code: coupon })).status).toBe(200);
  const res = await c.agent.post('/api/orders').send(orderBody({ paymentMethod: 'eSewa' }));
  expect(res.status).toBe(201);
  return { ...c, product, order: res.body.data.order, payment: res.body.data.payment };
}

const verify = (data) => request(app).post('/api/payments/esewa/verify').send({ data });

describe('signature generation (HMAC-SHA256 / base64)', () => {
  test('matches node:crypto HMAC for arbitrary input', () => {
    const msg = 'total_amount=1981,transaction_uuid=BK-1,product_code=EPAYTEST';
    const expected = crypto.createHmac('sha256', env.ESEWA_SECRET_KEY).update(msg).digest('base64');
    expect(esewaService.sign(msg)).toBe(expected);
  });

  test('contract §12.2 reference vector (eSewa docs)', () => {
    expect(esewaService.generateSignature({ total_amount: '100', transaction_uuid: '11-201-13', product_code: 'EPAYTEST' }))
      .toBe('5DZywcrTKD0gia/rsSMcrRHmJl+4Tbol6S+lWgdJ94E=');
  });

  test('contract §12.2 worked-example vector', () => {
    expect(esewaService.generateSignature({ total_amount: '1981', transaction_uuid: 'BK-261216-7QK2M-1', product_code: 'EPAYTEST' }))
      .toBe('sDclX6sOetr3SUMIKcbdGysH0VZ4HnojLzLtouRTvD8=');
  });
});

describe('eSewa order placement → form fields', () => {
  test('fields per §12.3: amounts as integer strings that sum to total, valid signature, URLs, no stock decrement', async () => {
    const { order, payment, product } = await esewaOrder({ qty: 2, price: 900 });
    const f = payment.fields;
    expect(payment.method).toBe('eSewa');
    expect(payment.gatewayUrl).toBe(env.ESEWA_GATEWAY_URL);
    // 1800 subtotal, tax 234, delivery 0 (pickup) → 2034
    expect(f).toMatchObject({ amount: '1800', tax_amount: '234', product_service_charge: '0', product_delivery_charge: '0', total_amount: '2034', product_code: 'EPAYTEST' });
    for (const k of ['amount', 'tax_amount', 'total_amount', 'product_delivery_charge']) expect(f[k]).toMatch(/^\d+$/);
    expect(Number(f.amount) + Number(f.tax_amount) + Number(f.product_service_charge) + Number(f.product_delivery_charge)).toBe(Number(f.total_amount));
    expect(f.total_amount).toBe(String(order.pricing.total));
    expect(f.signed_field_names).toBe('total_amount,transaction_uuid,product_code');
    expect(f.signature).toBe(esewaService.generateSignature(f));
    expect(f.transaction_uuid).toBe(`${order.orderNumber}-1`);
    expect(f.transaction_uuid).toMatch(/^[A-Za-z0-9-]+$/);
    expect(f.success_url).toBe(`${env.CLIENT_URL}/payment/esewa/success`);
    expect(f.failure_url).toBe(`${env.CLIENT_URL}/payment/esewa/failure?orderId=${order._id}`);
    expect(JSON.stringify(payment)).not.toContain(env.ESEWA_SECRET_KEY);
    expect((await Product.findById(product._id)).stock).toBe(10);
    expect(order.isPaid).toBe(false);
    expect(order.canPay).toBe(true);
    expect(new Date(order.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 60 * 1000);
  });
});

describe('POST /payments/esewa/verify', () => {
  test('valid callback (status COMPLETE): marks paid, decrements stock once, sends email, calls status check with order total', async () => {
    const { order, payment, product, user } = await esewaOrder({ qty: 2 });
    const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
    const res = await verify(data);
    expect(res.status).toBe(200);
    expect(res.body.data.alreadyProcessed).toBe(false);
    expect(res.body.data.order).toMatchObject({ _id: order._id, isPaid: true, paymentStatus: 'Paid', status: 'Pending', total: order.pricing.total });

    expect(statusSpy).toHaveBeenCalledTimes(1);
    expect(statusSpy).toHaveBeenCalledWith({ productCode: 'EPAYTEST', totalAmount: String(order.pricing.total), transactionUuid: payment.fields.transaction_uuid });

    const p = await Product.findById(product._id);
    expect(p.stock).toBe(8);
    expect(p.soldCount).toBe(2);
    const o = await Order.findById(order._id);
    expect(o.stockDecremented).toBe(true);
    expect(o.esewa.refId).toBe('0001TS9');
    expect(o.esewa.transactionCode).toBe('000AWEO');
    expect(o.expiresAt).toBeNull();
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
    expect(mailSpy.mock.calls[0][0].to).toBe(user.email);
  });

  test('replayed callback is idempotent: 200 alreadyProcessed, no 2nd status check, no 2nd decrement or email', async () => {
    const { payment, product } = await esewaOrder({ qty: 2 });
    const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
    expect((await verify(data)).status).toBe(200);
    await flush();
    const again = await verify(data);
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyProcessed).toBe(true);
    expect(statusSpy).toHaveBeenCalledTimes(1);
    expect((await Product.findById(product._id)).stock).toBe(8);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test('eSewa thousands-separator amount format ("2,034.0") is accepted', async () => {
    const { payment } = await esewaOrder({ qty: 2 });
    const res = await verify(esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: '2,034.0' }));
    expect(res.status).toBe(200);
  });

  test('concurrent verifies (5×) → exactly one stock decrement and one email', async () => {
    const { payment, product, order } = await esewaOrder({ qty: 3 });
    const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
    const results = await Promise.all(Array.from({ length: 5 }, () => verify(data)));
    results.forEach((r) => expect(r.status).toBe(200));
    expect(results.filter((r) => r.body.data.alreadyProcessed === false)).toHaveLength(1);
    expect((await Product.findById(product._id)).stock).toBe(7);
    const o = await Order.findById(order._id);
    expect(o.statusHistory.filter((h) => /eSewa payment verified/.test(h.note))).toHaveLength(1);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  describe('rejections (order must stay unpaid, stock untouched)', () => {
    let ctx;
    beforeEach(async () => {
      ctx = await esewaOrder({ qty: 2 });
    });
    const expectUnpaid = async () => {
      const o = await Order.findById(ctx.order._id);
      expect(o.isPaid).toBe(false);
      expect((await Product.findById(ctx.product._id)).stock).toBe(10);
    };
    const base = () => ({ transaction_uuid: ctx.payment.fields.transaction_uuid, total_amount: ctx.payment.fields.total_amount });

    test('tampered total_amount after signing → 400 PAYMENT_SIGNATURE_INVALID', async () => {
      const res = await verify(esewaCallback({ ...base(), tamper: { total_amount: '1.0' } }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
      expect(statusSpy).not.toHaveBeenCalled();
      await expectUnpaid();
    });

    test('tampered status after signing → 400 PAYMENT_SIGNATURE_INVALID', async () => {
      const res = await verify(esewaCallback({ ...base(), status: 'PENDING', tamper: { status: 'COMPLETE' } }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
      await expectUnpaid();
    });

    test('signature made with a different key → 400', async () => {
      const payload = { transaction_code: 'X', status: 'COMPLETE', ...base(), product_code: 'EPAYTEST', signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names' };
      const msg = payload.signed_field_names.split(',').map((f) => `${f}=${payload[f]}`).join(',');
      const sig = crypto.createHmac('sha256', 'attacker-key').update(msg).digest('base64');
      const res = await verify(esewaCallback({ ...base(), signature: sig }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
      await expectUnpaid();
    });

    test('garbage signature of different length → 400 (no crash in timingSafeEqual)', async () => {
      const res = await verify(esewaCallback({ ...base(), signature: 'abc' }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
    });

    test('signed_field_names omitting status/total_amount → 400 PAYMENT_SIGNATURE_INVALID', async () => {
      const res = await verify(esewaCallback({ ...base(), signed_field_names: 'transaction_uuid,product_code' }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
      await expectUnpaid();
    });

    test('correctly signed but wrong amount → 400 PAYMENT_AMOUNT_MISMATCH', async () => {
      const res = await verify(esewaCallback({ ...base(), total_amount: '10.0' }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');
      expect(statusSpy).not.toHaveBeenCalled();
      await expectUnpaid();
    });

    test('unknown transaction_uuid → 404 ORDER_NOT_FOUND', async () => {
      const res = await verify(esewaCallback({ ...base(), transaction_uuid: 'BK-000000-XXXXX-1' }));
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
      await expectUnpaid();
    });

    test('wrong product_code (validly signed) → 400 PAYMENT_SIGNATURE_INVALID', async () => {
      const res = await verify(esewaCallback({ ...base(), product_code: 'OTHERMERCHANT' }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
      await expectUnpaid();
    });

    test('payload status PENDING → 402 PAYMENT_NOT_COMPLETE', async () => {
      const res = await verify(esewaCallback({ ...base(), status: 'PENDING' }));
      expect(res.status).toBe(402);
      expect(res.body.error.code).toBe('PAYMENT_NOT_COMPLETE');
      expect(res.body.error.details[0].message).toBe('PENDING');
      await expectUnpaid();
    });

    test.each(['PENDING', 'NOT_FOUND', 'CANCELED', 'FULL_REFUND', 'AMBIGUOUS'])('status-check returns %s → 402, order unpaid', async (s) => {
      statusSpy.mockResolvedValue({ status: s });
      const res = await verify(esewaCallback(base()));
      expect(res.status).toBe(402);
      expect(res.body.error.code).toBe('PAYMENT_NOT_COMPLETE');
      expect(res.body.error.details[0].message).toBe(s);
      await expectUnpaid();
    });

    test('status-check network failure → 502 PAYMENT_GATEWAY_UNAVAILABLE, order unchanged, retry later succeeds', async () => {
      const { default: AppError } = await import('../src/utils/AppError.js');
      statusSpy.mockRejectedValueOnce(new AppError(502, 'PAYMENT_GATEWAY_UNAVAILABLE', 'down'));
      const data = esewaCallback(base());
      const res = await verify(data);
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('PAYMENT_GATEWAY_UNAVAILABLE');
      await expectUnpaid();
      const retry = await verify(data);
      expect(retry.status).toBe(200);
      expect((await Product.findById(ctx.product._id)).stock).toBe(8);
    });

    test.each([
      ['not base64 JSON', Buffer.from('hello').toString('base64'), 'PAYMENT_PAYLOAD_INVALID'],
      ['missing fields', Buffer.from(JSON.stringify({ status: 'COMPLETE' })).toString('base64'), 'PAYMENT_PAYLOAD_INVALID'],
      ['non-base64 charset', '{"a":1}', 'VALIDATION_ERROR'],
    ])('malformed data (%s) → 400 %s', async (_n, data, code) => {
      const res = await verify(data);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(code);
    });

    test('NoSQL operator in data body is rejected', async () => {
      const res = await request(app).post('/api/payments/esewa/verify').send({ data: { $ne: null } });
      expect(res.status).toBe(400);
      await expectUnpaid();
    });
  });

  test('coupon usage is counted only at verified payment for eSewa', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 5 });
    const { payment } = await esewaOrder({ qty: 2, coupon: 'WELCOME10' });
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(0);
    expect((await verify(esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount }))).status).toBe(200);
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(1);
  });

  test('stock sold out between placement and payment → order still paid, stockShortfall flagged', async () => {
    const { payment, product, order } = await esewaOrder({ qty: 2 });
    await Product.updateOne({ _id: product._id }, { stock: 1 });
    const res = await verify(esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount }));
    expect(res.status).toBe(200);
    const o = await Order.findById(order._id);
    expect(o.isPaid).toBe(true);
    expect(o.stockShortfall).toBe(true);
    expect(o.stockDecremented).toBe(false);
    expect((await Product.findById(product._id)).stock).toBe(1);
  });

  test('late payment after auto-expiry → 409 ORDER_EXPIRED, Refund Due, no stock change', async () => {
    const { payment, product, order } = await esewaOrder({ qty: 2 });
    expect(await expireStaleEsewaOrders(new Date(Date.now() + 31 * 60 * 1000))).toBe(1);
    const res = await verify(esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_EXPIRED');
    const o = await Order.findById(order._id);
    expect(o).toMatchObject({ status: 'Cancelled', isPaid: true, paymentStatus: 'Refund Due' });
    expect((await Product.findById(product._id)).stock).toBe(10);
  });
});

describe('initiate / failure / status / expiry', () => {
  test('failure marks Failed (idempotent); initiate issues a new uuid (-2), resets to Pending; old uuid still verifiable', async () => {
    const { agent, order, payment } = await esewaOrder();
    // v1.1 §12.6: owner-only, exact response shape, canRetry → canPay
    const f1 = await agent.post('/api/payments/esewa/failure').send({ orderId: order._id });
    expect(f1.status).toBe(200);
    expect(f1.body.data).toEqual({ orderId: order._id, orderNumber: order.orderNumber, paymentStatus: 'Failed', canPay: true, expiresAt: order.expiresAt });
    const f2 = await agent.post('/api/payments/esewa/failure').send({ orderId: order._id });
    expect(f2.status).toBe(200);
    expect(f2.body.data.paymentStatus).toBe('Failed');

    const init = await agent.post('/api/payments/esewa/initiate').send({ orderId: order._id });
    expect(init.status).toBe(200);
    expect(init.body.data.payment.fields.transaction_uuid).toBe(`${order.orderNumber}-2`);
    expect(init.body.data.payment.fields.signature).toBe(esewaService.generateSignature(init.body.data.payment.fields));
    const o = await Order.findById(order._id);
    expect(o.paymentStatus).toBe('Pending');
    expect(o.esewa.attempts).toHaveLength(2);
    expect(new Date(o.expiresAt).toISOString()).toBe(order.expiresAt); // not extended

    const res = await verify(esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount }));
    expect(res.status).toBe(200);
  });

  test('v1.1 failure endpoint: anonymous → 401, other customer → 404, order unchanged', async () => {
    const { order } = await esewaOrder();
    const anon = await request(app).post('/api/payments/esewa/failure').send({ orderId: order._id });
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('UNAUTHORIZED');
    const other = await customerAgent();
    const res = await other.agent.post('/api/payments/esewa/failure').send({ orderId: order._id });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(JSON.stringify(res.body)).not.toContain(order.orderNumber);
    expect((await Order.findById(order._id)).paymentStatus).toBe('Pending');
  });

  test('initiate on COD → 400 INVALID_PAYMENT_METHOD; expired → 410; paid → 409', async () => {
    const product = await createProduct();
    const c = await customerAgent();
    const cod = await placeOrder(c.agent, product, 1);
    const r1 = await c.agent.post('/api/payments/esewa/initiate').send({ orderId: cod.body.data.order._id });
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('INVALID_PAYMENT_METHOD');

    const e = await esewaOrder();
    await Order.updateOne({ _id: e.order._id }, { expiresAt: new Date(Date.now() - 1000) });
    const r2 = await e.agent.post('/api/payments/esewa/initiate').send({ orderId: e.order._id });
    expect(r2.status).toBe(410);
    expect(r2.body.error.code).toBe('ORDER_EXPIRED');

    const p = await esewaOrder();
    await verify(esewaCallback({ transaction_uuid: p.payment.fields.transaction_uuid, total_amount: p.payment.fields.total_amount }));
    const r3 = await p.agent.post('/api/payments/esewa/initiate').send({ orderId: p.order._id });
    expect(r3.status).toBe(409);
    expect(r3.body.error.code).toBe('ORDER_ALREADY_PAID');
  });

  test('status reconciliation: PENDING reports without change; COMPLETE marks paid once', async () => {
    const { agent, order, product } = await esewaOrder({ qty: 2 });
    statusSpy.mockResolvedValueOnce({ status: 'PENDING' });
    const r1 = await agent.post(`/api/payments/esewa/status/${order._id}`);
    expect(r1.status).toBe(200);
    expect(r1.body.data.esewaStatus).toBe('PENDING');
    expect((await Order.findById(order._id)).isPaid).toBe(false);

    const r2 = await agent.post(`/api/payments/esewa/status/${order._id}`);
    expect(r2.status).toBe(200);
    expect(r2.body.data).toMatchObject({ esewaStatus: 'COMPLETE', alreadyProcessed: false });
    expect((await Product.findById(product._id)).stock).toBe(8);
    const r3 = await agent.post(`/api/payments/esewa/status/${order._id}`);
    expect(r3.body.data.alreadyProcessed).toBe(true);
    expect((await Product.findById(product._id)).stock).toBe(8);
  });

  test('expireStaleEsewaOrders only cancels unpaid, expired eSewa orders', async () => {
    const fresh = await esewaOrder();
    const stale = await esewaOrder();
    await Order.updateOne({ _id: stale.order._id }, { expiresAt: new Date(Date.now() - 1000) });
    const product = await createProduct();
    const c = await customerAgent();
    const cod = await placeOrder(c.agent, product, 1);
    expect(await expireStaleEsewaOrders()).toBe(1);
    expect((await Order.findById(stale.order._id))).toMatchObject({ status: 'Cancelled', paymentStatus: 'Failed', cancelReason: 'Payment not completed' });
    expect((await Order.findById(fresh.order._id)).status).toBe('Pending');
    expect((await Order.findById(cod.body.data.order._id)).status).toBe('Pending');
  });
});
