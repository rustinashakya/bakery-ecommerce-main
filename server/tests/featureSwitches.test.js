// ORDER_EMAILS_ENABLED and ESEWA_ENABLED.
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import env from '../src/config/env.js';
import Order from '../src/models/Order.js';
import StoreSettings from '../src/models/StoreSettings.js';
import { emailService } from '../src/services/email.service.js';
import { esewaService } from '../src/services/esewa.service.js';
import { invalidateSettingsCache } from '../src/services/settings.service.js';
import { inChild } from './helpers/child.js';
import {
  addToCart, adminAgent, app, createProduct, customerAgent, esewaCallback, flush, orderBody, placeOrder, request, useTestDb,
} from './helpers/index.js';

useTestDb();

const original = { ORDER_EMAILS_ENABLED: env.ORDER_EMAILS_ENABLED, ESEWA_ENABLED: env.ESEWA_ENABLED };
let mailSpy;
beforeEach(() => {
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
  jest.spyOn(esewaService, 'checkEsewaStatus').mockImplementation(async (a) => ({
    product_code: a.productCode, transaction_uuid: a.transactionUuid, total_amount: Number(a.totalAmount), status: 'COMPLETE', ref_id: 'REF1',
  }));
});
afterEach(() => {
  Object.assign(env, original);
  invalidateSettingsCache();
  jest.restoreAllMocks();
});

const setEsewa = (on) => {
  env.ESEWA_ENABLED = on;
  invalidateSettingsCache();
};
const save = (admin, body) => admin.put('/api/admin/settings').send(body);
const publicSettings = async () => (await request(app).get('/api/settings')).body.data.settings;
const outcome = (res) => [res.status, res.body];

async function esewaOrder() {
  const product = await createProduct({ variants: [{ label: '1kg', price: 900 }] });
  const c = await customerAgent();
  const res = await placeOrder(c.agent, product, 1, { paymentMethod: 'eSewa' });
  expect(res.status).toBe(201);
  const { order, payment } = res.body.data;
  const data = esewaCallback({ transaction_uuid: payment.fields.transaction_uuid, total_amount: payment.fields.total_amount });
  return { ...c, order, callback: () => request(app).post('/api/payments/esewa/verify').send({ data }) };
}

describe('defaults', () => {
  const read = (vars) =>
    inChild("const { env } = await import('./src/config/env.js'); done([env.ORDER_EMAILS_ENABLED, env.ESEWA_ENABLED]);", vars);

  test.each(['development', 'production'])('both are off when unset in %s', async (NODE_ENV) => {
    expect(await read({ NODE_ENV })).toEqual([false, false]);
  });

  test('both are on when unset in test', async () => {
    expect(await read({ NODE_ENV: 'test' })).toEqual([true, true]);
  });

  test('explicit values win in every mode', async () => {
    expect(await read({ NODE_ENV: 'production', ORDER_EMAILS_ENABLED: 'true', ESEWA_ENABLED: 'true' })).toEqual([true, true]);
    expect(await read({ NODE_ENV: 'test', ORDER_EMAILS_ENABLED: 'false', ESEWA_ENABLED: 'false' })).toEqual([false, false]);
  });
});

describe('assertEnv', () => {
  const check = (vars) =>
    inChild(
      "const { assertEnv } = await import('./src/config/env.js'); let error = null; try { assertEnv(); } catch (e) { error = e.message; } done(error);",
      { NODE_ENV: 'production', ...vars },
    );

  test('ESEWA_SECRET_KEY is required only while eSewa is on', async () => {
    expect(await check({ ESEWA_SECRET_KEY: '' })).toBeNull();
    expect(await check({ ESEWA_SECRET_KEY: '', ESEWA_ENABLED: 'true' })).toMatch(/ESEWA_SECRET_KEY/);
    expect(await check({ ESEWA_ENABLED: 'true' })).toBeNull();
  });

  test('JWT_SECRET is required either way', async () => {
    expect(await check({ JWT_SECRET: '' })).toMatch(/JWT_SECRET/);
  });
});

describe('order emails', () => {
  test('off: placing, updating and cancelling orders sends nothing', async () => {
    env.ORDER_EMAILS_ENABLED = false;
    const product = await createProduct();
    const { agent } = await customerAgent();
    const { agent: admin } = await adminAgent();
    const first = await placeOrder(agent, product);
    expect(first.status).toBe(201);
    expect((await admin.patch(`/api/admin/orders/${first.body.data.order._id}/status`).send({ status: 'Confirmed' })).status).toBe(200);
    const second = await placeOrder(agent, product);
    expect((await agent.patch(`/api/orders/${second.body.data.order._id}/cancel`).send({})).status).toBe(200);
    await flush();
    expect(mailSpy).not.toHaveBeenCalled();
  });

  test('off: a completed online payment sends nothing but still marks the order paid', async () => {
    env.ORDER_EMAILS_ENABLED = false;
    const { order, callback } = await esewaOrder();
    expect((await callback()).status).toBe(200);
    await flush();
    expect((await Order.findById(order._id)).isPaid).toBe(true);
    expect(mailSpy).not.toHaveBeenCalled();
  });

  test('off: signup and password reset emails still go out', async () => {
    env.ORDER_EMAILS_ENABLED = false;
    await request(app).post('/api/auth/register').send({ name: 'Sita Sharma', email: 'sita@example.com', password: 'Customer@1234' });
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
    expect(mailSpy.mock.calls[0][0].html).toMatch(/verify-email\//);
    await request(app).post('/api/auth/forgot-password').send({ email: 'sita@example.com' });
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(2);
    expect(mailSpy.mock.calls[1][0].html).toMatch(/reset-password\//);
  });

  test('on: a placed order is confirmed by email', async () => {
    env.ORDER_EMAILS_ENABLED = true;
    const { agent } = await customerAgent();
    expect((await placeOrder(agent, await createProduct())).status).toBe(201);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });
});

describe('eSewa off', () => {
  test('a new order is refused exactly as when the store toggle is off; cash still works', async () => {
    const { agent } = await customerAgent();
    const { agent: admin } = await adminAgent();
    await addToCart(agent, await createProduct());
    const attempt = () => agent.post('/api/orders').send(orderBody({ paymentMethod: 'eSewa' }));

    expect((await save(admin, { esewaEnabled: false })).status).toBe(200);
    const byToggle = await attempt();
    expect((await save(admin, { esewaEnabled: true })).status).toBe(200);
    setEsewa(false);
    const bySwitch = await attempt();
    expect([bySwitch.status, bySwitch.body.error?.code]).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
    expect(outcome(bySwitch)).toEqual(outcome(byToggle));
    expect(await Order.countDocuments()).toBe(0);
    expect((await agent.post('/api/orders').send(orderBody())).status).toBe(201);
  });

  test('initiate is refused exactly as when the store toggle is off', async () => {
    const { agent, order } = await esewaOrder();
    const { agent: admin } = await adminAgent();
    const attempt = () => agent.post('/api/payments/esewa/initiate').send({ orderId: order._id });
    await save(admin, { esewaEnabled: false });
    const byToggle = await attempt();
    await save(admin, { esewaEnabled: true });
    setEsewa(false);
    const bySwitch = await attempt();
    expect(bySwitch.status).toBe(400);
    expect(outcome(bySwitch)).toEqual(outcome(byToggle));
  });

  test('an order started earlier can still be verified', async () => {
    const { order, callback } = await esewaOrder();
    setEsewa(false);
    const res = await callback();
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({ _id: order._id, isPaid: true, paymentStatus: 'Paid' });
  });

  test('status check, failure and switching to cash still work for earlier orders', async () => {
    const a = await esewaOrder();
    const b = await esewaOrder();
    setEsewa(false);
    expect((await a.agent.post(`/api/payments/esewa/status/${a.order._id}`)).status).toBe(200);
    expect((await Order.findById(a.order._id)).isPaid).toBe(true);
    expect((await b.agent.post('/api/payments/esewa/failure').send({ orderId: b.order._id })).status).toBe(200);
    const cod = await b.agent.post(`/api/orders/${b.order._id}/switch-to-cod`).send({});
    expect(cod.status).toBe(200);
    expect(cod.body.data.order.paymentMethod).toBe('COD');
  });

  test('public and admin settings report the effective value and availability', async () => {
    const { agent: admin } = await adminAgent();
    const both = async () => [await publicSettings(), (await admin.get('/api/admin/settings')).body.data.settings];
    for (const s of await both()) expect(s).toMatchObject({ esewaEnabled: true, esewaAvailable: true });
    setEsewa(false);
    for (const s of await both()) expect(s).toMatchObject({ esewaEnabled: false, esewaAvailable: false, codEnabled: true });
    expect((await StoreSettings.findOne().lean()).esewaEnabled).toBe(true);
  });

  test('available but toggled off by the store → esewaEnabled false, esewaAvailable true', async () => {
    const { agent: admin } = await adminAgent();
    const put = await save(admin, { esewaEnabled: false });
    expect(put.body.data.settings).toMatchObject({ esewaEnabled: false, esewaAvailable: true });
    expect(await publicSettings()).toMatchObject({ esewaEnabled: false, esewaAvailable: true });
  });

  test.each([[true, false], [false, true]])('saving settings keeps the stored value (stored %s, sent %s)', async (storedValue, sent) => {
    const { agent: admin } = await adminAgent();
    expect((await save(admin, { esewaEnabled: storedValue })).status).toBe(200);
    setEsewa(false);
    const res = await save(admin, { esewaEnabled: sent, deliveryFee: 175 });
    expect(res.status).toBe(200);
    expect(res.body.data.settings).toMatchObject({ deliveryFee: 175, esewaEnabled: false, esewaAvailable: false });
    const doc = await StoreSettings.findOne().lean();
    expect(doc).toMatchObject({ esewaEnabled: storedValue, deliveryFee: 175 });
    expect(doc).not.toHaveProperty('esewaAvailable');
    setEsewa(true);
    expect((await publicSettings()).esewaEnabled).toBe(storedValue);
  });

  test('esewaAvailable cannot be changed through the API', async () => {
    const { agent: admin } = await adminAgent();
    setEsewa(false);
    const res = await save(admin, { esewaAvailable: true, deliveryFee: 175 });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.esewaAvailable).toBe(false);
  });

  test('the last usable payment method cannot be turned off, even though eSewa is stored as on', async () => {
    const { agent: admin } = await adminAgent();
    setEsewa(false);
    const res = await save(admin, { khaltiEnabled: false, codEnabled: false });
    expect([res.status, res.body.error?.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(res.body.error.details.map((d) => d.field)).toContain('codEnabled');
    expect((await save(admin, { esewaEnabled: true, khaltiEnabled: false, codEnabled: false })).status).toBe(400);
    expect((await save(admin, { khaltiEnabled: false })).status).toBe(200);
    expect((await save(admin, { codEnabled: false })).status).toBe(400);
  });
});
