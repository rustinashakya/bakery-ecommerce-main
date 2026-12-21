// Separate file: the limiter's in-memory store lives for the whole module registry of this file.
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { app, request, useTestDb } from './helpers/index.js';

useTestDb();

beforeAll(() => {
  process.env.RATE_LIMIT_IN_TEST = 'true';
});
afterAll(() => {
  delete process.env.RATE_LIMIT_IN_TEST;
});

describe('auth rate limiter (10 / 15 min / IP)', () => {
  test('11th login attempt → 429 RATE_LIMITED with standard error envelope + RateLimit headers', async () => {
    const statuses = [];
    let last;
    for (let i = 0; i < 11; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      last = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'Wrong@1234' });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(last.status).toBe(429);
    expect(last.body).toEqual({ success: false, error: expect.objectContaining({ code: 'RATE_LIMITED' }) });
    expect(Object.keys(last.headers).some((h) => h.toLowerCase().startsWith('ratelimit'))).toBe(true);
  });

  test('the auth limiter does not apply to non-auth routes (products still served)', async () => {
    const res = await request(app).get('/api/products');
    expect(res.status).toBe(200);
  });
});
