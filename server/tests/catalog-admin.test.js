import { describe, expect, test } from '@jest/globals';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import {
  adminAgent, app, createCategory, createCoupon, createProduct, customerAgent, placeOrder, request, useTestDb,
} from './helpers/index.js';

useTestDb();

describe('health & public catalog', () => {
  test('GET /health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'connected' });
  });

  test('GET /products hides inactive products and products of inactive categories; pagination meta', async () => {
    const hiddenCat = await createCategory({ isActive: false });
    await createProduct({ name: 'Visible Loaf' });
    await createProduct({ name: 'Inactive Loaf', isActive: false });
    await createProduct({ name: 'Hidden Cat Loaf', category: hiddenCat._id });
    const res = await request(app).get('/api/products?limit=1');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p) => p.name)).toEqual(['Visible Loaf']);
    expect(res.body.meta.pagination).toEqual({ page: 1, limit: 1, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false });
    const beyond = await request(app).get('/api/products?page=9');
    expect(beyond.status).toBe(200);
    expect(beyond.body.data).toEqual([]);
  });

  test('filters: price range, dietary (all), sort price_asc; minPrice > maxPrice → 400', async () => {
    const cat = await createCategory();
    await createProduct({ category: cat._id, name: 'Cheap', variants: [{ label: 'A', price: 100 }], dietaryTags: ['Vegan', 'Eggless'] });
    await createProduct({ category: cat._id, name: 'Mid', variants: [{ label: 'A', price: 500 }], dietaryTags: ['Vegan'] });
    await createProduct({ category: cat._id, name: 'Dear', variants: [{ label: 'A', price: 2000 }] });
    const r1 = await request(app).get('/api/products?minPrice=100&maxPrice=600&sort=price_asc');
    expect(r1.body.data.map((p) => p.name)).toEqual(['Cheap', 'Mid']);
    const r2 = await request(app).get('/api/products?dietary=Vegan,Eggless');
    expect(r2.body.data.map((p) => p.name)).toEqual(['Cheap']);
    expect((await request(app).get('/api/products?minPrice=600&maxPrice=100')).status).toBe(400);
    expect((await request(app).get('/api/products?limit=49')).status).toBe(400);
    expect((await request(app).get('/api/products?sort=evil')).status).toBe(400);
  });

  test('GET /products/:idOrSlug: inactive → 404 for public, visible for admin', async () => {
    const p = await createProduct({ isActive: false });
    expect((await request(app).get(`/api/products/${p.slug}`)).status).toBe(404);
    const { agent } = await adminAgent();
    expect((await agent.get(`/api/products/${p._id}`)).status).toBe(200);
  });
});

describe('wishlist', () => {
  test('add is idempotent, inactive product → 404, list includes product cards', async () => {
    const p = await createProduct();
    const gone = await createProduct({ isActive: false });
    const { agent } = await customerAgent();
    expect((await agent.post(`/api/wishlist/${p._id}`)).body.data.wishlist).toEqual([String(p._id)]);
    expect((await agent.post(`/api/wishlist/${p._id}`)).body.data.wishlist).toEqual([String(p._id)]);
    expect((await agent.post(`/api/wishlist/${gone._id}`)).status).toBe(404);
    const list = await agent.get('/api/wishlist');
    expect(list.body.data.items[0]).toMatchObject({ _id: String(p._id), isActive: true });
    expect((await agent.delete(`/api/wishlist/${p._id}`)).body.data.wishlist).toEqual([]);
  });
});

describe('reviews (verified buyers)', () => {
  async function deliveredOrder() {
    const product = await createProduct();
    const c = await customerAgent();
    const id = (await placeOrder(c.agent, product, 1)).body.data.order._id;
    await Order.updateOne({ _id: id }, { status: 'Delivered', deliveredAt: new Date() });
    return { ...c, product };
  }

  test('delivered buyer can review once; rating recalculated; hidden review excluded', async () => {
    const { agent, product } = await deliveredOrder();
    const elig = await agent.get(`/api/reviews/eligibility/${product._id}`);
    expect(elig.body.data).toMatchObject({ canReview: true, reason: null });
    const r = await agent.post('/api/reviews').send({ productId: String(product._id), rating: 4, comment: 'Lovely crumb and crust.' });
    expect(r.status).toBe(201);
    expect(r.body.data.review.isVerifiedPurchase).toBe(true);
    expect((await Product.findById(product._id)).ratingAverage).toBe(4);
    const dup = await agent.post('/api/reviews').send({ productId: String(product._id), rating: 5, comment: 'Second review attempt.' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('REVIEW_EXISTS');

    const { agent: admin } = await adminAgent();
    const hide = await admin.patch(`/api/admin/reviews/${r.body.data.review._id}/visibility`).send({ isHidden: true });
    expect(hide.status).toBe(200);
    expect((await Product.findById(product._id)).ratingCount).toBe(0);
    const pub = await request(app).get(`/api/reviews/product/${product._id}`);
    expect(pub.body.data).toHaveLength(0);
  });

  test('public review shows first name + last initial only', async () => {
    const { agent, product } = await deliveredOrder();
    await agent.patch('/api/auth/me').send({ name: 'Sita Sharma' });
    await agent.post('/api/reviews').send({ productId: String(product._id), rating: 5, comment: 'Best cake in Kathmandu!' });
    const pub = await request(app).get(`/api/reviews/product/${product._id}`);
    expect(pub.body.data[0].user.name).toBe('Sita S.');
    expect(pub.body.data[0].user.email).toBeUndefined();
    expect(pub.body.meta.summary).toMatchObject({ ratingAverage: 5, ratingCount: 1 });
  });

  test('rating out of range / short comment → 400', async () => {
    const { agent, product } = await deliveredOrder();
    expect((await agent.post('/api/reviews').send({ productId: String(product._id), rating: 6, comment: 'Lovely crumb and crust.' })).status).toBe(400);
    expect((await agent.post('/api/reviews').send({ productId: String(product._id), rating: 5, comment: 'short' })).status).toBe(400);
  });
});

describe('admin categories & coupons', () => {
  test('category CRUD: duplicate name 409, delete in use 409 with details', async () => {
    const { agent } = await adminAgent();
    const c = await agent.post('/api/categories').send({ name: 'Cookies' });
    expect(c.status).toBe(201);
    expect(c.body.data.category.slug).toBe('cookies');
    expect((await agent.post('/api/categories').send({ name: 'Cookies' })).body.error.code).toBe('CATEGORY_EXISTS');
    await createProduct({ category: c.body.data.category._id });
    await createProduct({ category: c.body.data.category._id, isArchived: true, isActive: false, archivedAt: new Date() });
    const del = await agent.delete(`/api/categories/${c.body.data.category._id}`);
    expect(del.status).toBe(409);
    // v1.2 §6.6: CATEGORY_HAS_PRODUCTS (replaces CATEGORY_IN_USE); count includes archived products
    expect(del.body.error.code).toBe('CATEGORY_HAS_PRODUCTS');
    expect(del.body.error.details[0]).toMatchObject({ field: 'products', count: 2, archivedCount: 1 });
  });

  test('coupon create rules: lowercase code uppercased, past expiry 400, percentage > 90 400, flat with maxDiscount 400, duplicate 409', async () => {
    const { agent } = await adminAgent();
    const future = new Date(Date.now() + 7 * 86400000).toISOString();
    const ok = await agent.post('/api/coupons').send({ code: 'spring15', type: 'percentage', value: 15, expiresAt: future, usedCount: 50 });
    expect(ok.status).toBe(201);
    expect(ok.body.data.coupon).toMatchObject({ code: 'SPRING15', usedCount: 0, isExpired: false, isExhausted: false });
    expect((await agent.post('/api/coupons').send({ code: 'SPRING15', type: 'flat', value: 10, expiresAt: future })).body.error.code).toBe('COUPON_EXISTS');
    expect((await agent.post('/api/coupons').send({ code: 'OLD1', type: 'flat', value: 10, expiresAt: '2020-01-01T00:00:00Z' })).status).toBe(400);
    expect((await agent.post('/api/coupons').send({ code: 'BIG91', type: 'percentage', value: 91, expiresAt: future })).status).toBe(400);
    expect((await agent.post('/api/coupons').send({ code: 'FLATMAX', type: 'flat', value: 100, maxDiscount: 50, expiresAt: future })).status).toBe(400);
  });

  test('coupon update: code immutable, maxUses below usedCount 400, delete used coupon 409 COUPON_IN_USE', async () => {
    const coupon = await createCoupon({ code: 'USED5', usedCount: 5, maxUses: 10 });
    const { agent } = await adminAgent();
    const u = await agent.patch(`/api/coupons/${coupon._id}`).send({ code: 'HACKED', isActive: false });
    expect(u.status).toBe(200);
    expect(u.body.data.coupon).toMatchObject({ code: 'USED5', isActive: false });
    const below = await agent.patch(`/api/coupons/${coupon._id}`).send({ maxUses: 3 });
    expect(below.status).toBe(400);
    expect(below.body.error.code).toBe('VALIDATION_ERROR');
    const del = await agent.delete(`/api/coupons/${coupon._id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('COUPON_IN_USE');
  });
});

describe('admin dashboards', () => {
  test('stats: shape, 7/30 zero-filled series, revenue counts only Paid', async () => {
    const product = await createProduct({ variants: [{ label: 'A', price: 1000 }] });
    const { agent: cust } = await customerAgent();
    const id = (await placeOrder(cust, product, 1)).body.data.order._id; // COD unpaid
    const { agent } = await adminAgent();
    let s = (await agent.get('/api/admin/stats')).body.data;
    expect(s.revenueSeries).toHaveLength(7);
    expect(s.kpis).toMatchObject({ totalRevenue: 0, totalOrders: 1, pendingOrders: 1 });
    await agent.patch(`/api/admin/orders/${id}/mark-paid`);
    s = (await agent.get('/api/admin/stats?range=30d')).body.data;
    expect(s.revenueSeries).toHaveLength(30);
    expect(s.kpis.totalRevenue).toBe(1130);
    expect(s.kpis.averageOrderValue).toBe(1130);
    expect(s.revenueSeries.at(-1).revenue).toBe(1130);
  });

  test('admin orders list: statusCounts + inscriptions; customers list totals', async () => {
    const cake = await createProduct({ allowsInscription: true, variants: [{ label: '1kg', price: 1500 }] });
    const { agent: cust, user } = await customerAgent();
    const { addToCart, orderBody } = await import('./helpers/index.js');
    await addToCart(cust, cake, 1, 0, { inscription: 'Happy Birthday Aama!' });
    const id = (await cust.post('/api/orders').send(orderBody())).body.data.order._id;
    const { agent } = await adminAgent();
    const list = await agent.get('/api/admin/orders?hasInscription=true');
    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({ _id: id, hasInscription: true, inscriptions: ['Happy Birthday Aama!'] });
    expect(list.body.data[0].customer.email).toBe(user.email);
    expect(list.body.meta.statusCounts).toMatchObject({ all: 1, Pending: 1 });
    await agent.patch(`/api/admin/orders/${id}/mark-paid`);
    const customers = await agent.get('/api/admin/customers');
    expect(customers.body.data).toHaveLength(1); // admins excluded
    expect(customers.body.data[0]).toMatchObject({ orderCount: 1, totalSpent: 1695 });
    expect(customers.body.data[0].password).toBeUndefined();
  });
});
