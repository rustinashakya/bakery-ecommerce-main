import { describe, expect, test } from '@jest/globals';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import User from '../src/models/User.js';
import { addToCart, adminAgent, createProduct, customerAgent, orderBody, useTestDb } from './helpers/index.js';

useTestDb();

const pickup = (extra = {}) => orderBody({ paymentMethod: 'COD', fulfillmentType: 'pickup', ...extra });

describe('ordering needs a confirmed email', () => {
  test.each(['COD', 'Stripe', 'Khalti'])('unverified customer cannot place a %s order and nothing changes', async (paymentMethod) => {
    const { agent } = await customerAgent({ isEmailVerified: false });
    const product = await createProduct();
    await addToCart(agent, product, 2);
    const res = await agent.post('/api/orders').send(pickup({ paymentMethod }));
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('EMAIL_NOT_VERIFIED');
    expect(await Order.countDocuments()).toBe(0);
    expect((await Product.findById(product._id)).stock).toBe(10);
    expect((await agent.get('/api/cart')).body.data.cart.items).toHaveLength(1);
  });

  test('a forged isEmailVerified in the body does not help', async () => {
    const { agent } = await customerAgent({ isEmailVerified: false });
    await addToCart(agent, await createProduct(), 1);
    expect((await agent.post('/api/orders').send(pickup({ isEmailVerified: true }))).status).toBe(403);
  });

  test('the same session can order once the email is confirmed', async () => {
    const { agent, user } = await customerAgent({ isEmailVerified: false });
    await addToCart(agent, await createProduct(), 1);
    expect((await agent.post('/api/orders').send(pickup())).status).toBe(403);
    await User.updateOne({ _id: user._id }, { isEmailVerified: true });
    expect((await agent.post('/api/orders').send(pickup())).status).toBe(201);
  });

  test('an order placed earlier can still be cancelled while unverified', async () => {
    const { agent, user } = await customerAgent();
    await addToCart(agent, await createProduct(), 1);
    const { order } = (await agent.post('/api/orders').send(pickup())).body.data;
    await User.updateOne({ _id: user._id }, { isEmailVerified: false });
    expect((await agent.patch(`/api/orders/${order._id}/cancel`).send({ reason: 'Changed my mind' })).status).toBe(200);
  });

  test('admins are not affected', async () => {
    const { agent, user } = await adminAgent();
    await User.updateOne({ _id: user._id }, { isEmailVerified: false });
    expect((await agent.post('/api/orders').send(pickup())).status).not.toBe(403);
  });
});
