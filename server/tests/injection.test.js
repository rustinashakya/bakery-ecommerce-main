import { describe, expect, test } from '@jest/globals';
import env from '../src/config/env.js';
import { adminAgent, app, createProduct, createUser, customerAgent, request, useTestDb } from './helpers/index.js';

useTestDb();

describe('NoSQL injection', () => {
  test('login with {"$gt": ""} email/password → 400, never logs in', async () => {
    await createUser({ email: 'victim@example.com' });
    for (const body of [
      { email: { $gt: '' }, password: { $gt: '' } },
      { email: 'victim@example.com', password: { $ne: null } },
      { email: { $regex: '.*' }, password: 'x' },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).post('/api/auth/login').send(body);
      expect(res.status).toBe(400);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  test('forgot-password with operator payload → 400', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: { $ne: 'x' } });
    expect(res.status).toBe(400);
  });

  test('query-string operators (search[$ne]=x, category[$gt]=) are not interpreted', async () => {
    await createProduct({ name: 'Chocolate Cake' });
    const r1 = await request(app).get('/api/products?search[$ne]=x');
    expect([200, 400]).toContain(r1.status);
    if (r1.status === 200) expect(r1.body.data.length).toBeLessThanOrEqual(1);
    // 'simple' query parser keeps "minPrice[$gt]" as a literal unknown key → stripped by zod
    const r2 = await request(app).get('/api/products?minPrice[$gt]=999999');
    expect(r2.status).toBe(200);
    expect(r2.body.data).toHaveLength(1);
  });

  test('regex metacharacters in search are escaped (no ReDoS / wildcard match)', async () => {
    await createProduct({ name: 'Chocolate Cake' });
    const res = await request(app).get(`/api/products?search=${encodeURIComponent('.*')}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });

  test('$-prefixed keys in nested bodies are stripped (product update cannot inject $set)', async () => {
    const product = await createProduct({ stock: 5 });
    const { agent } = await adminAgent();
    const res = await agent.patch(`/api/products/${product._id}`).send({ name: 'Renamed Bake', $set: { stock: 9999 }, 'stock.x': 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.product.stock).toBe(5);
  });

  test('order id params with operators / non-ObjectIds → 400', async () => {
    const { agent } = await customerAgent();
    const res = await agent.get('/api/orders/%7B%22%24ne%22%3Anull%7D');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('validation & error envelope', () => {
  test('malformed JSON → 400 INVALID_JSON', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: expect.objectContaining({ code: 'INVALID_JSON' }) });
  });

  test('unknown route → 404 ROUTE_NOT_FOUND', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  test('unknown fields stripped on product create (server-managed fields ignored)', async () => {
    const { createCategory } = await import('./helpers/index.js');
    const cat = await createCategory();
    const { agent } = await adminAgent();
    const res = await agent.post('/api/products').send({
      name: 'Test Loaf', description: 'A good loaf of bread.', category: String(cat._id), variants: [{ label: 'Loaf', price: 300 }],
      soldCount: 999, ratingAverage: 5, minPrice: 1, slug: 'hijack', images: [{ url: 'https://evil' }],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.product).toMatchObject({ soldCount: 0, ratingAverage: 0, minPrice: 300, slug: 'test-loaf', images: [] });
  });

  test('non-integer NPR price rejected', async () => {
    const { createCategory } = await import('./helpers/index.js');
    const cat = await createCategory();
    const { agent } = await adminAgent();
    const res = await agent.post('/api/products').send({ name: 'Loaf', description: 'A good loaf of bread.', category: String(cat._id), variants: [{ label: 'Loaf', price: 299.5 }] });
    expect(res.status).toBe(400);
  });

  test('security headers (helmet) and CORS locked to CLIENT_URL', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example.com');
    const ok = await request(app).get('/api/health').set('Origin', env.CLIENT_URL);
    expect(ok.headers['access-control-allow-origin']).toBe(env.CLIENT_URL);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
  });

  test('4xx errors use the envelope without stack traces', async () => {
    const res = await request(app).get('/api/products?page=0');
    expect(res.status).toBe(400);
    expect(res.body.error.stack).toBeUndefined();
  });
});
