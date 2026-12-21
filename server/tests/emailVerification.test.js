// Email address confirmation: signup link, POST /auth/verify-email/:token, POST /auth/resend-verification.
import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import env from '../src/config/env.js';
import User from '../src/models/User.js';
import { emailService } from '../src/services/email.service.js';
import {
  addToCart, adminAgent, app, createProduct, createUser, flush, loginAgent, orderBody, PASSWORD, request, useTestDb,
} from './helpers/index.js';

useTestDb();

const HOUR = 3600 * 1000;
const EMAIL = 'sita@example.com';
const LINK = /\/verify-email\/([a-f0-9]{64})/;
const RESET_LINK = /reset-password\/([a-f0-9]{64})/;
const sha256 = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

let mailSpy;
beforeEach(() => {
  mailSpy = jest.spyOn(emailService, 'send').mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

const lastMatch = async (re) => {
  await flush();
  return re.exec(mailSpy.mock.calls.at(-1)?.[0].html)?.[1];
};
const lastToken = () => lastMatch(LINK);
const stored = () => User.findOne({ email: EMAIL }).select('+emailVerifyToken +emailVerifyExpires').lean();
const verify = (token) => request(app).post(`/api/auth/verify-email/${token}`);
const resend = (agent) => agent.post('/api/auth/resend-verification');
const forgot = () => request(app).post('/api/auth/forgot-password').send({ email: EMAIL });

/** Registers through the API; returns the logged-in agent, response and emailed token. */
async function signUp(overrides = {}) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name: 'Sita Sharma', email: EMAIL, password: PASSWORD, ...overrides });
  expect(res.status).toBe(201);
  return { agent, res, token: await lastToken() };
}

const setExpiry = (date) => User.collection.updateOne({ email: EMAIL }, { $set: { emailVerifyExpires: date } });

/** Makes the current link look older, so the one-minute wait has passed. */
async function ageLink(ms = 61 * 1000) {
  await setExpiry(new Date((await stored()).emailVerifyExpires.getTime() - ms));
}

describe('signup', () => {
  test('returns an unverified user and emails one link to CLIENT_URL', async () => {
    const { res, token } = await signUp();
    expect(res.body.data.user.isEmailVerified).toBe(false);
    expect(mailSpy).toHaveBeenCalledTimes(1);
    const mail = mailSpy.mock.calls[0][0];
    expect(mail.to).toBe(EMAIL);
    expect(mail.subject).toBeTruthy();
    expect(mail.html).toContain(`${env.CLIENT_URL}/verify-email/${token}`);
    expect(mail.text).toContain(`${env.CLIENT_URL}/verify-email/${token}`);
  });

  test('stores only the SHA-256 hash, valid for about 24 hours', async () => {
    const { token } = await signUp();
    const user = await stored();
    expect(user.emailVerifyToken).toBe(sha256(token));
    expect(JSON.stringify(user)).not.toContain(token);
    const left = user.emailVerifyExpires.getTime() - Date.now();
    expect(left).toBeGreaterThan(23.9 * HOUR);
    expect(left).toBeLessThanOrEqual(24 * HOUR);
  });

  test('the token, its hash and its expiry never appear in API responses', async () => {
    const { agent, res, token } = await signUp();
    const { agent: admin } = await adminAgent();
    const bodies = [
      res.body,
      (await agent.get('/api/auth/me')).body,
      (await agent.patch('/api/auth/me').send({ name: 'Sita S' })).body,
      (await request(app).post('/api/auth/login').send({ email: EMAIL, password: PASSWORD })).body,
      (await admin.get('/api/admin/users')).body,
    ];
    await ageLink();
    bodies.push((await resend(agent)).body);
    const next = await lastToken();
    bodies.push((await verify(next)).body);
    const text = JSON.stringify(bodies);
    for (const secret of [token, sha256(token), next, sha256(next), 'emailVerifyToken', 'emailVerifyExpires']) {
      expect(text).not.toContain(secret);
    }
  });

  test('token fields are hidden from default queries and from toJSON', async () => {
    await signUp();
    const plain = await User.findOne({ email: EMAIL });
    expect(plain.emailVerifyToken).toBeUndefined();
    expect(plain.emailVerifyExpires).toBeUndefined();
    const full = await User.findOne({ email: EMAIL }).select('+emailVerifyToken +emailVerifyExpires');
    expect(full.emailVerifyToken).toBeDefined();
    expect(full.toJSON()).not.toHaveProperty('emailVerifyToken');
    expect(full.toJSON()).not.toHaveProperty('emailVerifyExpires');
  });

  test('isEmailVerified and token fields cannot be set by the client', async () => {
    const chosen = 'a'.repeat(64);
    const extra = { isEmailVerified: true, emailVerifyToken: sha256(chosen), emailVerifyExpires: new Date(Date.now() + HOUR) };
    const { agent, res } = await signUp(extra);
    expect(res.body.data.user.isEmailVerified).toBe(false);
    const patched = await agent.patch('/api/auth/me').send({ name: 'Sita S', ...extra });
    expect(patched.status).toBe(200);
    expect(patched.body.data.user.isEmailVerified).toBe(false);
    expect((await stored()).isEmailVerified).toBe(false);
    expect((await verify(chosen)).status).toBe(400);
  });

  test('an account created before this field existed is reported as false, not missing', async () => {
    const old = await createUser();
    await User.collection.updateOne({ _id: old._id }, { $unset: { isEmailVerified: '' } });
    const agent = await loginAgent(old);
    expect((await agent.get('/api/auth/me')).body.data.user.isEmailVerified).toBe(false);
  });

  test('a new customer can log in but can order only after opening the link', async () => {
    const { token } = await signUp();
    const agent = await loginAgent({ email: EMAIL });
    await addToCart(agent, await createProduct());
    expect((await agent.post('/api/orders').send(orderBody())).status).toBe(403);
    await verify(token);
    expect((await agent.post('/api/orders').send(orderBody())).status).toBe(201);
  });
});

describe('POST /api/auth/verify-email/:token', () => {
  test('verifies the account without logging anyone in', async () => {
    const { agent, token } = await signUp();
    const res = await verify(token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, message: 'Email verified' });
    expect(res.body.data).toEqual({ verified: true });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await agent.get('/api/auth/me')).body.data.user.isEmailVerified).toBe(true);
    expect((await stored()).emailVerifyToken).toBeUndefined();
  });

  test('a link works once', async () => {
    const { token } = await signUp();
    expect((await verify(token)).status).toBe(200);
    const again = await verify(token);
    expect(again.status).toBe(400);
    expect(again.body.error).toMatchObject({ code: 'VERIFY_TOKEN_INVALID', message: 'Verification link is invalid or has expired' });
  });

  test('simultaneous uses of one link succeed exactly once', async () => {
    const { token } = await signUp();
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => verify(token)))).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 400, 400, 400, 400]);
  });

  test('an expired link is refused and leaves the account unverified', async () => {
    const { token } = await signUp();
    await setExpiry(new Date(Date.now() - 1000));
    const res = await verify(token);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VERIFY_TOKEN_INVALID');
    expect((await stored()).isEmailVerified).toBe(false);
  });

  test('an unknown token and the stored hash itself are refused', async () => {
    const { token } = await signUp();
    for (const t of ['0'.repeat(64), sha256(token)]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await verify(t);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VERIFY_TOKEN_INVALID');
    }
  });

  test.each(['abc', 'z'.repeat(64), 'a'.repeat(65)])('malformed token %s → 400', async (t) => {
    expect((await verify(t)).status).toBe(400);
  });

  test('reset and verification tokens are not interchangeable', async () => {
    const { token } = await signUp();
    expect((await request(app).post(`/api/auth/reset-password/${token}`).send({ password: 'Reset@5678' })).status).toBe(400);
    await forgot();
    expect((await verify(await lastMatch(RESET_LINK))).status).toBe(400);
  });
});

describe('POST /api/auth/resend-verification', () => {
  test('requires login', async () => {
    expect((await resend(request(app))).status).toBe(401);
    expect(mailSpy).not.toHaveBeenCalled();
  });

  test('sends a new link and disables the old one', async () => {
    const { agent, token } = await signUp();
    await ageLink();
    const res = await resend(agent);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ message: 'Verification email sent', data: null });
    const next = await lastToken();
    expect(mailSpy).toHaveBeenCalledTimes(2);
    expect(mailSpy.mock.calls[1][0].to).toBe(EMAIL);
    expect(next).not.toBe(token);
    expect((await verify(token)).status).toBe(400);
    expect((await verify(next)).status).toBe(200);
  });

  test('within a minute of the last link → 429, no email, old link still works', async () => {
    const { agent, token } = await signUp();
    const res = await resend(agent);
    expect(res.status).toBe(429);
    expect(res.body.error).toMatchObject({ code: 'RATE_LIMITED', message: 'Please wait a minute before requesting another email.' });
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
    expect((await verify(token)).status).toBe(200);
  });

  test('the wait is still active at 50 seconds and restarts after each resend', async () => {
    const { agent } = await signUp();
    await ageLink(50 * 1000);
    expect((await resend(agent)).status).toBe(429);
    await ageLink(11 * 1000);
    expect((await resend(agent)).status).toBe(200);
    expect((await resend(agent)).status).toBe(429);
  });

  test('parallel requests send one email', async () => {
    const { agent } = await signUp();
    await ageLink();
    const statuses = (await Promise.all([resend(agent), resend(agent), resend(agent)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 429, 429]);
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(2); // signup + one resend
  });

  test('works after the previous link has expired', async () => {
    const { agent } = await signUp();
    await setExpiry(new Date(Date.now() - HOUR));
    expect((await resend(agent)).status).toBe(200);
    expect((await verify(await lastToken())).status).toBe(200);
  });

  test('works for an older account that never had a link', async () => {
    const old = await createUser();
    await User.collection.updateOne({ _id: old._id }, { $unset: { isEmailVerified: '' } });
    const agent = await loginAgent(old);
    expect((await resend(agent)).status).toBe(200);
    expect((await verify(await lastToken())).status).toBe(200);
  });

  test('already verified → 200, no email', async () => {
    const { agent, token } = await signUp();
    await verify(token);
    const res = await resend(agent);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Your email is already verified');
    await flush();
    expect(mailSpy).toHaveBeenCalledTimes(1);
  });

  test('a failing mail server does not fail the request', async () => {
    const { agent } = await signUp();
    await ageLink();
    mailSpy.mockRejectedValue(new Error('smtp down'));
    expect((await resend(agent)).status).toBe(200);
    await flush();
  });
});

describe('password reset', () => {
  test('completing a reset verifies the email; only asking for one does not', async () => {
    await signUp();
    await forgot();
    const raw = await lastMatch(RESET_LINK);
    expect((await stored()).isEmailVerified).toBe(false);
    const res = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Reset@5678' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.isEmailVerified).toBe(true);
    expect((await stored()).isEmailVerified).toBe(true);
  });
});

// Last: the limiter's counter lives for the whole file.
describe('rate limiting', () => {
  beforeAll(() => { process.env.RATE_LIMIT_IN_TEST = 'true'; });
  afterAll(() => { delete process.env.RATE_LIMIT_IN_TEST; });

  test('verify and resend share the auth limit of 10 per 15 minutes', async () => {
    const { agent } = await signUp(); // counts as 1
    for (let i = 0; i < 9; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      expect((await verify('0'.repeat(64))).status).toBe(400);
    }
    const blocked = await verify('0'.repeat(64));
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    await ageLink();
    expect((await resend(agent)).status).toBe(429);
  });
});
