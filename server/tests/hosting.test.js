// Single-service hosting: static client + SPA fallback, CSP, first-boot sample data, hosting env vars.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import env from '../src/config/env.js';
import { cloneSettingsDefaults, SETTINGS_KEY } from '../src/config/settingsDefaults.js';
import { errorHandler, notFound } from '../src/middleware/errorHandler.js';
import { cspDirectives, mountClient } from '../src/middleware/serveClient.js';
import { Category, Coupon, Order, Product, Review, StoreSettings, User } from '../src/models/index.js';
import { inChild } from './helpers/child.js';
import { app, createCategory, createProduct, createUser, request, useTestDb } from './helpers/index.js';

const DEFAULT_ADMIN_PASSWORD = 'Admin@1234';
// 32 bytes as base64 = 44 characters, including "+", "/" and "=".
const STRONG_PASSWORD = `${'aB3+/xY9'.repeat(5)}zQ7=`;

const SEED_CODE = `
  const { connectDB, disconnectDB } = await import('./src/config/db.js');
  const { seedIfEmpty } = await import('./seed/seed.js');
  await connectDB();
  let out;
  try { out = { result: await seedIfEmpty() }; } catch (err) { out = { error: err.message }; }
  await disconnectDB();
  done(out);
`;
const seedInChild = (vars) => inChild(SEED_CODE, vars);

const counts = async () => {
  const entries = await Promise.all(
    [User, Category, Product, Order, Coupon, Review, StoreSettings].map(async (m) => [m.modelName, await m.countDocuments()]),
  );
  return Object.fromEntries(entries);
};

describe('mountClient', () => {
  const INDEX = '<!doctype html><title>bakery-index-marker</title><div id="root"></div>';
  const SECRET = 'outside-dist-marker';
  let root;
  let web;
  let mounted;

  const build = (dir) => {
    const a = express();
    a.use(helmet({ contentSecurityPolicy: { directives: cspDirectives() } }));
    const api = express.Router();
    api.get('/ping', (req, res) => res.json({ ok: true }));
    a.use('/api', api);
    const result = mountClient(a, dir);
    a.use(notFound);
    a.use(errorHandler);
    return { a, result };
  };

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-hosting-'));
    const dist = path.join(root, 'dist');
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(root, 'empty'));
    fs.mkdirSync(path.join(root, 'dist-private'));
    fs.writeFileSync(path.join(dist, 'index.html'), INDEX);
    fs.writeFileSync(path.join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log("asset-marker")');
    fs.writeFileSync(path.join(dist, '.env'), SECRET);
    fs.writeFileSync(path.join(root, 'secret.txt'), SECRET);
    fs.writeFileSync(path.join(root, 'dist-private', 'secret.txt'), SECRET);
    ({ a: web, result: mounted } = build(dist));
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  test.each(['empty', 'does-not-exist'])('returns false and changes nothing when index.html is missing (%s)', async (dir) => {
    const { a, result } = build(path.join(root, dir));
    expect(result).toBe(false);
    const res = await request(a).get('/');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect((await request(a).get('/api/ping')).body).toEqual({ ok: true });
  });

  test('returns true and serves index.html at / without long-lived caching', async () => {
    expect(mounted).toBe(true);
    const res = await request(web).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toBe(INDEX);
    expect(res.headers['cache-control']).toMatch(/no-cache/);
    expect(res.headers['cache-control']).not.toMatch(/immutable/);
  });

  test('/index.html is not cached either', async () => {
    const res = await request(web).get('/index.html');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/no-cache/);
  });

  test('assets get a one-year immutable cache', async () => {
    const res = await request(web).get('/assets/index-abc123.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toMatch(/immutable/);
    expect(Number(/max-age=(\d+)/.exec(res.headers['cache-control'])?.[1])).toBeGreaterThanOrEqual(31536000);
  });

  test('files outside /assets are served but not marked immutable', async () => {
    const res = await request(web).get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/svg/);
    expect(res.headers['cache-control'] || '').not.toMatch(/immutable/);
  });

  test.each(['/products', '/products/chocolate-cake', '/admin/orders', '/checkout?step=2', '/payment/esewa/success?data=eyJhIjoxLjV9', '/apiary'])(
    'client route %s falls back to index.html uncached',
    async (url) => {
      const res = await request(web).get(url).set('Accept', 'text/html');
      expect(res.status).toBe(200);
      expect(res.text).toBe(INDEX);
      expect(res.headers['cache-control']).toMatch(/no-cache/);
    },
  );

  test('HEAD on a client route succeeds with an empty body', async () => {
    const res = await request(web).head('/products');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text || '').toBe('');
  });

  test.each(['post', 'put', 'patch', 'delete'])('%s on a client route is not answered with index.html', async (method) => {
    const res = await request(web)[method]('/products');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('bakery-index-marker');
  });

  test.each(['/api', '/api/', '/api/nope', '/api/nope/deeper', '/API/nope'])('unknown API path %s returns a JSON 404', async (url) => {
    const res = await request(web).get(url).set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.text).not.toContain('bakery-index-marker');
  });

  test('known API routes still work', async () => {
    expect((await request(web).get('/api/ping')).body).toEqual({ ok: true });
  });

  test.each(['/assets/x.js', '/assets/x.css', '/missing.png', '/robots.txt'])('missing file %s is a 404, not index.html', async (url) => {
    const res = await request(web).get(url);
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('bakery-index-marker');
    expect(res.headers['cache-control'] || '').not.toMatch(/immutable/);
  });

  describe('path traversal', () => {
    let server;
    beforeAll((done) => { server = web.listen(0, '127.0.0.1', done); });
    afterAll((done) => { server.close(done); });

    // Raw request: normal clients collapse ".." before sending.
    const raw = (p) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: server.address().port, path: p, agent: false }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }).on('error', reject);
    });

    test.each([
      '/../secret.txt',
      '/assets/../../secret.txt',
      '/%2e%2e/secret.txt',
      '/%2e%2e%2fsecret.txt',
      '/assets/%2e%2e/%2e%2e/secret.txt',
      '/..%5csecret.txt',
      '/..\\secret.txt',
      '/%252e%252e%252fsecret.txt',
      '/../dist-private/secret.txt',
      '/secret.txt%00.html',
      '//../secret.txt',
      '/.env',
    ])('%s does not leak a file', async (p) => {
      const res = await raw(p);
      expect(res.body).not.toContain(SECRET);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });

    test('a malformed escape does not cause a server error', async () => {
      const res = await raw('/%E0%A4%A');
      expect(res.status).toBeLessThan(500);
      expect(res.body).not.toContain(root);
    });
  });
});

describe('Content-Security-Policy on the real app', () => {
  let csp;
  beforeAll(async () => {
    const res = await request(app).get('/api/no-such-route');
    csp = Object.fromEntries(
      (res.headers['content-security-policy'] || '').split(';').map((d) => {
        const [name, ...values] = d.trim().split(/\s+/);
        return [name, values];
      }),
    );
  });

  test('forms may post to this site and to eSewa only', () => {
    expect(csp['form-action']).toEqual(expect.arrayContaining(["'self'", new URL(env.ESEWA_GATEWAY_URL).origin, 'https://*.esewa.com.np']));
    expect(csp['form-action']).not.toContain('*');
    expect(csp['form-action']).not.toContain('https:');
  });

  test('scripts are limited to this origin', () => {
    expect(csp['script-src']).toEqual(["'self'"]);
    expect(csp['script-src-attr'] ?? ["'none'"]).toEqual(["'none'"]);
  });

  test('Google Fonts stylesheets and font files are allowed', () => {
    expect(csp['style-src']).toEqual(expect.arrayContaining(["'self'", 'https://fonts.googleapis.com']));
    expect(csp['font-src']).toEqual(expect.arrayContaining(["'self'", 'https://fonts.gstatic.com']));
  });

  test('remote, inline and preview images are allowed', () => {
    expect(csp['img-src']).toEqual(expect.arrayContaining(["'self'", 'https:', 'data:', 'blob:']));
  });

  test('plugins stay blocked and API calls to this origin stay allowed', () => {
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['connect-src'] ?? csp['default-src']).toContain("'self'");
  });
});

describe('seedIfEmpty', () => {
  useTestDb();

  test('importing the seed module neither touches the database nor exits', async () => {
    await createUser();
    const before = await counts();
    const out = await inChild(`
      const mod = await import('./seed/seed.js');
      const { default: mongoose } = await import('mongoose');
      await new Promise((r) => { setTimeout(r, 1000); });
      done({ type: typeof mod.seedIfEmpty, state: mongoose.connection.readyState });
    `);
    expect(out).toEqual({ type: 'function', state: 0 });
    expect(await counts()).toEqual(before);
  });

  test('fills an empty database once; admin uses SEED_ADMIN_PASSWORD, not the default', async () => {
    expect(STRONG_PASSWORD).toHaveLength(44);
    expect(await seedInChild({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: STRONG_PASSWORD })).toEqual({ result: true });

    const after = await counts();
    for (const name of ['User', 'Category', 'Product', 'Order', 'Coupon', 'Review']) expect(after[name]).toBeGreaterThan(0);
    expect(after.StoreSettings).toBe(1);
    expect(await User.countDocuments({ isEmailVerified: true })).toBe(after.User);

    const login = (password) => request(app).post('/api/auth/login').send({ email: 'admin@bakery.com', password });
    const ok = await login(STRONG_PASSWORD);
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.role).toBe('admin');
    expect((await login(DEFAULT_ADMIN_PASSWORD)).status).toBe(401);

    const products = await request(app).get('/api/products');
    expect(products.status).toBe(200);
    expect(JSON.stringify(products.body)).toContain('slug');

    // second boot, even with another password: nothing changes
    const { password: hash } = await User.findOne({ email: 'admin@bakery.com' }).select('+password');
    expect(await seedInChild({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: 'Different@12345' })).toEqual({ result: false });
    expect(await counts()).toEqual(after);
    expect((await User.findOne({ email: 'admin@bakery.com' }).select('+password')).password).toBe(hash);
  }, 90000);

  test('works when store settings already exist, and keeps them', async () => {
    const existing = await StoreSettings.create({ ...cloneSettingsDefaults(), key: SETTINGS_KEY });
    expect(await seedInChild({ SEED_ADMIN_PASSWORD: STRONG_PASSWORD })).toEqual({ result: true });
    const settings = await StoreSettings.find();
    expect(settings).toHaveLength(1);
    expect(String(settings[0]._id)).toBe(String(existing._id));
    expect(await Product.countDocuments()).toBeGreaterThan(0);
  }, 60000);

  test.each([
    ['one user', () => createUser()],
    ['one category', () => createCategory()],
    ['one product', async () => { await createProduct(); await Category.deleteMany({}); }],
    ['one order', () => Order.collection.insertOne({ orderNumber: 'BK-TEST-0001', createdAt: new Date() })],
  ])('a database holding just %s is left untouched', async (_label, arrange) => {
    await arrange();
    const before = await counts();
    expect(await seedInChild({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: STRONG_PASSWORD })).toEqual({ result: false });
    expect(await counts()).toEqual(before);
  });

  test('production refuses to seed without SEED_ADMIN_PASSWORD and writes nothing', async () => {
    const out = await seedInChild({ NODE_ENV: 'production' });
    expect(out.result).toBeUndefined();
    expect(out.error).toMatch(/SEED_ADMIN_PASSWORD/);
    const after = await counts();
    expect(Object.values(after).every((n) => n === 0)).toBe(true);
  });
});

describe('hosting environment variables', () => {
  const clientUrl = (vars) => inChild("const { env } = await import('./src/config/env.js'); done(env.CLIENT_URL);", vars);
  const trustProxy = (value) =>
    inChild("const { app } = await import('./src/app.js'); done(app.get('trust proxy') ?? false);", { TRUST_PROXY: value });

  test('CLIENT_URL wins over RENDER_EXTERNAL_URL', async () => {
    expect(await clientUrl({ CLIENT_URL: 'https://shop.example.com/', RENDER_EXTERNAL_URL: 'https://x.onrender.com' })).toBe('https://shop.example.com');
  });

  test('CLIENT_URL falls back to RENDER_EXTERNAL_URL, without a trailing slash', async () => {
    expect(await clientUrl({ RENDER_EXTERNAL_URL: 'https://x.onrender.com/' })).toBe('https://x.onrender.com');
  });

  test('CLIENT_URL defaults to the local dev client', async () => {
    expect(await clientUrl()).toBe('http://localhost:5173');
  });

  test.each([['1', 1], ['2', 2], ['3', 3]])('TRUST_PROXY=%s trusts that many hops', async (value, hops) => {
    expect(await trustProxy(value)).toBe(hops);
  });

  test.each(['', 'false', '0'])('TRUST_PROXY=%j trusts no proxy', async (value) => {
    expect(await trustProxy(value)).toBeFalsy();
  });

  test('TRUST_PROXY=true enables proxy trust', async () => {
    expect(await trustProxy('true')).toBeTruthy();
  });
});
