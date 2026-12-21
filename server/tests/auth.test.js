import { describe, expect, jest, test, afterEach } from '@jest/globals';
import bcrypt from 'bcryptjs';
import User from '../src/models/User.js';
import { emailService } from '../src/services/email.service.js';
import { app, createUser, flush, loginAgent, PASSWORD, request, useTestDb } from './helpers/index.js';

useTestDb();
afterEach(() => jest.restoreAllMocks());

const reg = (overrides = {}) => ({ name: 'Sita Sharma', email: 'sita@example.com', password: 'Customer@1234', phone: '9841234567', ...overrides });

const cookieOf = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('token='));

describe('POST /api/auth/register', () => {
  test('201, sets HttpOnly SameSite=Strict cookie, no token or password in body', async () => {
    const res = await request(app).post('/api/auth/register').send(reg());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const c = cookieOf(res);
    expect(c).toBeDefined();
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/Path=\//);
    expect(c).toMatch(/Max-Age=604800/);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/password/i);
    expect(res.body.data.token).toBeUndefined();
    expect(res.body.data.user).toMatchObject({ email: 'sita@example.com', role: 'customer' });
  });

  test('stores a bcrypt hash (cost >= 10), never plaintext', async () => {
    await request(app).post('/api/auth/register').send(reg());
    const u = await User.findOne({ email: 'sita@example.com' }).select('+password');
    expect(u.password).not.toBe('Customer@1234');
    expect(u.password).toMatch(/^\$2[aby]\$(\d\d)\$/);
    expect(Number(u.password.split('$')[2])).toBeGreaterThanOrEqual(10);
    expect(await bcrypt.compare('Customer@1234', u.password)).toBe(true);
  });

  test('cannot self-assign role admin (role stripped)', async () => {
    const res = await request(app).post('/api/auth/register').send(reg({ role: 'admin' }));
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('customer');
    expect((await User.findOne({ email: 'sita@example.com' })).role).toBe('customer');
  });

  test('duplicate email → 409 EMAIL_TAKEN (case-insensitive)', async () => {
    await request(app).post('/api/auth/register').send(reg());
    const res = await request(app).post('/api/auth/register').send(reg({ email: 'SITA@Example.com' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  test.each([
    ['weak password', { password: 'password' }],
    ['bad email', { email: 'nope' }],
    ['short name', { name: 'A' }],
    ['bad phone', { phone: '12345' }],
  ])('invalid input (%s) → 400 VALIDATION_ERROR with details', async (_n, o) => {
    const res = await request(app).post('/api/auth/register').send(reg(o));
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  test('sends exactly one email, with a confirmation link (non-blocking)', async () => {
    const spy = jest.spyOn(emailService, 'send').mockResolvedValue({});
    await request(app).post('/api/auth/register').send(reg());
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    const mail = spy.mock.calls[0][0];
    expect(mail.to).toBe('sita@example.com');
    expect(mail.html).toMatch(/\/verify-email\/[a-f0-9]{64}/);
  });

  test('email failure does not fail the request', async () => {
    jest.spyOn(emailService, 'send').mockRejectedValue(new Error('smtp down'));
    const res = await request(app).post('/api/auth/register').send(reg());
    expect(res.status).toBe(201);
    await flush();
  });
});

describe('login / me / logout', () => {
  test('login 200 with cookie, wrong password → 401 INVALID_CREDENTIALS, unknown email same', async () => {
    const u = await createUser();
    const ok = await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(cookieOf(ok)).toMatch(/HttpOnly/i);
    expect(JSON.stringify(ok.body)).not.toMatch(/password|token/i);

    const bad = await request(app).post('/api/auth/login').send({ email: u.email, password: 'Wrong@1234' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'Wrong@1234' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.message).toBe(bad.body.error.message);
  });

  test('GET /me requires cookie (401 UNAUTHORIZED), works with cookie and never leaks password', async () => {
    const anon = await request(app).get('/api/auth/me');
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('UNAUTHORIZED');

    const u = await createUser();
    const agent = await loginAgent(u);
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(u.email);
    expect(me.body.data.user).not.toHaveProperty('password');
    expect(me.body.data.user).not.toHaveProperty('passwordResetToken');
    expect(me.body.data.user).not.toHaveProperty('passwordChangedAt');
  });

  test('garbage token → 401 TOKEN_INVALID', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'token=abc.def.ghi');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  test('logout clears the cookie (Max-Age=0) and /me is then 401', async () => {
    const u = await createUser();
    const agent = await loginAgent(u);
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(200);
    const c = cookieOf(out);
    expect(c).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('PATCH /me strips role/email', async () => {
    const u = await createUser();
    const agent = await loginAgent(u);
    const res = await agent.patch('/api/auth/me').send({ name: 'New Name', role: 'admin', email: 'x@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ name: 'New Name', role: 'customer', email: u.email });
  });

  test('change password: wrong current → 401, success re-issues a working cookie, old token rejected', async () => {
    const u = await createUser();
    const agent = await loginAgent(u);
    const oldCookie = (await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD })).headers['set-cookie'][0].split(';')[0];

    const wrong = await agent.patch('/api/auth/me/password').send({ currentPassword: 'Nope@1234', newPassword: 'NewPass@5678' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    // passwordChangedAt is backdated 1s; a token issued >2s before the change must be rejected
    await new Promise((r) => { setTimeout(r, 2100); });
    const ok = await agent.patch('/api/auth/me/password').send({ currentPassword: PASSWORD, newPassword: 'NewPass@5678' });
    expect(ok.status).toBe(200);
    expect(cookieOf(ok)).toBeDefined();
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    const stale = await request(app).get('/api/auth/me').set('Cookie', oldCookie);
    expect(stale.status).toBe(401);
    expect(stale.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('forgot / reset password', () => {
  test('forgot-password always 200 (no account enumeration) and emails a 64-hex token link', async () => {
    const spy = jest.spyOn(emailService, 'send').mockResolvedValue({});
    const u = await createUser();
    const none = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    const some = await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    expect(none.status).toBe(200);
    expect(some.status).toBe(200);
    expect(none.body.message).toBe(some.body.message);
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    const { html, text, to } = spy.mock.calls[0][0];
    expect(to).toBe(u.email);
    expect(`${html} ${text}`).toMatch(/reset-password\/[a-f0-9]{64}/);
  });

  test('reset with emailed token → 200 + cookie + login with new password; token is single-use; stored hashed', async () => {
    const spy = jest.spyOn(emailService, 'send').mockResolvedValue({});
    const u = await createUser();
    await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    await flush();
    const raw = `${spy.mock.calls[0][0].html}`.match(/reset-password\/([a-f0-9]{64})/)[1];
    const stored = await User.findById(u._id).select('+passwordResetToken');
    expect(stored.passwordResetToken).toBeDefined();
    expect(stored.passwordResetToken).not.toBe(raw);

    const res = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Reset@5678' });
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toMatch(/HttpOnly/i);
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: 'Reset@5678' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD })).status).toBe(401);

    const again = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Again@5678' });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('RESET_TOKEN_INVALID');
  });

  test('expired token → 400 RESET_TOKEN_INVALID; malformed token → 400 VALIDATION_ERROR', async () => {
    const u = await createUser();
    const doc = await User.findById(u._id);
    const raw = doc.createPasswordResetToken();
    doc.passwordResetExpires = new Date(Date.now() - 1000);
    await doc.save({ validateModifiedOnly: true });
    const expired = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Reset@5678' });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('RESET_TOKEN_INVALID');
    const malformed = await request(app).post('/api/auth/reset-password/not-a-token').send({ password: 'Reset@5678' });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('addresses', () => {
  const addr = { label: 'Home', fullName: 'Sita Sharma', phone: '9841234567', street: 'House 12, Ganesh Marg', area: 'Baneshwor', city: 'Kathmandu' };
  test('city outside delivery zone rejected; max 5 → ADDRESS_LIMIT', async () => {
    const u = await createUser();
    const agent = await loginAgent(u);
    const bad = await agent.post('/api/auth/addresses').send({ ...addr, city: 'Pokhara' });
    expect(bad.status).toBe(400);
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      expect((await agent.post('/api/auth/addresses').send(addr)).status).toBe(201);
    }
    const sixth = await agent.post('/api/auth/addresses').send(addr);
    expect(sixth.status).toBe(400);
    expect(sixth.body.error.code).toBe('ADDRESS_LIMIT');
  });
});

describe('session invalidation on reset', () => {
  test('an existing session cookie stops working after a password reset', async () => {
    const spy = jest.spyOn(emailService, 'send').mockResolvedValue({});
    const u = await createUser();
    const agent = await loginAgent(u);
    await new Promise((r) => { setTimeout(r, 2100); });
    await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    await flush();
    const raw = `${spy.mock.calls[0][0].html}`.match(/reset-password\/([a-f0-9]{64})/)[1];
    expect((await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Reset@5678' })).status).toBe(200);
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('regression — tokenVersion (tv) claim', () => {
  const tokenOf = (res) => cookieOf(res).split(';')[0].slice('token='.length);
  const decode = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));

  test('JWT carries tv; a token issued milliseconds before a password change is rejected', async () => {
    const u = await createUser();
    const victimLogin = await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD });
    const stolen = tokenOf(victimLogin);
    expect(decode(stolen)).toMatchObject({ id: String(u._id), tv: 0 });

    const agent = await loginAgent(u);
    const ok = await agent.patch('/api/auth/me/password').send({ currentPassword: PASSWORD, newPassword: 'NewPass@5678' });
    expect(ok.status).toBe(200);
    expect(decode(tokenOf(ok)).tv).toBe(1);
    // no waiting: same-second token must already be invalid
    const stale = await request(app).get('/api/auth/me').set('Cookie', `token=${stolen}`);
    expect(stale.status).toBe(401);
    expect(stale.body.error.code).toBe('TOKEN_INVALID');
    expect((await agent.get('/api/auth/me')).status).toBe(200); // re-issued cookie works
  });

  test('password reset immediately invalidates existing sessions; tokenVersion never exposed', async () => {
    const spy = jest.spyOn(emailService, 'send').mockResolvedValue({});
    const u = await createUser();
    const agent = await loginAgent(u);
    await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    await flush();
    const raw = `${spy.mock.calls[0][0].html}`.match(/reset-password\/([a-f0-9]{64})/)[1];
    const reset = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Reset@5678' });
    expect(reset.status).toBe(200);
    expect(reset.body.data.user).not.toHaveProperty('tokenVersion');
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('forged token with a different tv → 401', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const { default: env } = await import('../src/config/env.js');
    const u = await createUser();
    const forged = jwt.sign({ id: String(u._id), tv: 5 }, env.JWT_SECRET, { expiresIn: '1h' });
    expect((await request(app).get('/api/auth/me').set('Cookie', `token=${forged}`)).status).toBe(401);
  });
});
