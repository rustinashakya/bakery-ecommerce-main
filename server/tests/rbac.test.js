import { beforeAll, describe, expect, test } from '@jest/globals';
import { connectDB } from '../src/config/db.js';
import { adminAgent, app, createUser, customerAgent, request } from './helpers/index.js';
import mongoose from 'mongoose';
import { afterAll } from '@jest/globals';
import { disconnectDB, clearDatabase } from '../src/config/db.js';

// One DB setup for the whole matrix (users are created once).
const FAKE = '6760b0000000000000000001';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/** Every admin-only endpoint (API_CONTRACT §15). `body` is a minimally valid payload. */
const ADMIN_ROUTES = [
  ['get', '/api/admin/stats'],
  ['get', '/api/admin/products'],
  ['get', '/api/admin/categories'],
  ['get', '/api/admin/orders'],
  ['patch', `/api/admin/orders/${FAKE}/status`, { status: 'Confirmed' }],
  ['patch', `/api/admin/orders/${FAKE}/mark-paid`],
  ['patch', `/api/admin/orders/${FAKE}/mark-refunded`, {}],
  ['get', '/api/admin/customers'],
  ['get', `/api/admin/customers/${FAKE}`],
  ['get', '/api/admin/reviews'],
  ['patch', `/api/admin/reviews/${FAKE}/visibility`, { isHidden: true }],
  ['delete', `/api/admin/reviews/${FAKE}`],
  // §5 products
  ['post', '/api/products', { name: 'X' }],
  ['patch', `/api/products/${FAKE}`, { name: 'New name' }],
  ['delete', `/api/products/${FAKE}`],
  ['post', `/api/products/${FAKE}/images`, 'upload'],
  ['delete', `/api/products/${FAKE}/images/${FAKE}`],
  ['patch', `/api/products/${FAKE}/images/order`, { imageIds: [FAKE] }],
  ['patch', `/api/products/${FAKE}/stock`, { stock: 5 }],
  ['patch', `/api/products/${FAKE}/toggles`, { isActive: false }],
  // §6 categories
  ['post', '/api/categories', { name: 'New Cat' }],
  ['patch', `/api/categories/${FAKE}`, { name: 'Renamed' }],
  ['put', `/api/categories/${FAKE}/image`, 'upload-single'],
  ['delete', `/api/categories/${FAKE}`],
  // §9 coupons
  ['get', '/api/coupons'],
  ['post', '/api/coupons', { code: 'NEWCODE', type: 'flat', value: 100, expiresAt: '2099-01-01T00:00:00.000Z' }],
  ['patch', `/api/coupons/${FAKE}`, { isActive: false }],
  ['delete', `/api/coupons/${FAKE}`],
];

function send(agentOrApp, [method, url, body]) {
  const req = (agentOrApp === app ? request(app) : agentOrApp)[method](url);
  if (body === 'upload') return req.attach('images', PNG, { filename: 'a.png', contentType: 'image/png' });
  if (body === 'upload-single') return req.attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
  return body ? req.send(body) : req;
}

let customer;
let admin;

beforeAll(async () => {
  await connectDB();
  await clearDatabase();
  customer = (await customerAgent()).agent;
  admin = (await adminAgent()).agent;
});
afterAll(async () => {
  await disconnectDB();
});

describe('RBAC matrix — every admin-only route', () => {
  test.each(ADMIN_ROUTES)('%s %s → anonymous 401', async (...r) => {
    const res = await send(app, r);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test.each(ADMIN_ROUTES)('%s %s → customer 403', async (...r) => {
    const res = await send(customer, r);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test.each(ADMIN_ROUTES)('%s %s → admin passes auth (not 401/403)', async (...r) => {
    const res = await send(admin, r);
    expect([401, 403]).not.toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });
});

describe('role cannot be forged', () => {
  test('a JWT for a customer who is later promoted in DB gets admin access (role read from DB), and vice versa', async () => {
    const u = await createUser();
    const { loginAgent } = await import('./helpers/index.js');
    const agent = await loginAgent(u);
    expect((await agent.get('/api/admin/stats')).status).toBe(403);
    await mongoose.model('User').updateOne({ _id: u._id }, { role: 'admin' });
    expect((await agent.get('/api/admin/stats')).status).toBe(200);
    await mongoose.model('User').updateOne({ _id: u._id }, { role: 'customer' });
    expect((await agent.get('/api/admin/stats')).status).toBe(403);
  });

  test('deleted user token → 401 TOKEN_INVALID', async () => {
    const u = await createUser();
    const { loginAgent } = await import('./helpers/index.js');
    const agent = await loginAgent(u);
    await mongoose.model('User').deleteOne({ _id: u._id });
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('customer-level routes require login', () => {
  const CUSTOMER_ROUTES = [
    ['get', '/api/cart'], ['post', '/api/cart/items', {}], ['get', '/api/wishlist'], ['post', '/api/coupons/validate', { code: 'ABC' }],
    ['get', '/api/orders/my'], ['post', '/api/orders', {}], ['get', `/api/orders/${FAKE}`], ['get', '/api/orders/slots?fulfillmentType=pickup'],
    ['post', '/api/payments/esewa/initiate', { orderId: FAKE }], ['post', `/api/payments/esewa/status/${FAKE}`],
    ['post', '/api/payments/khalti/initiate', { orderId: FAKE }], ['post', `/api/orders/${FAKE}/switch-to-cod`, {}],
    ['post', '/api/reviews', {}], ['get', '/api/auth/addresses'],
  ];
  test.each(CUSTOMER_ROUTES)('%s %s → anonymous 401', async (...r) => {
    expect((await send(app, r)).status).toBe(401);
  });
});
