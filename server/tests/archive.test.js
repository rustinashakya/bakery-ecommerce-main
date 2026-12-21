// v1.2 — product archive vs hard delete (contract §5.5 / §5.11, SPEC §17.6) and category delete 409 (§6.6).
import { jest } from '@jest/globals';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import Review from '../src/models/Review.js';
import User from '../src/models/User.js';
import { uploadService } from '../src/services/upload.service.js';
import cloudinary from '../src/config/cloudinary.js';
import {
  addToCart,
  adminAgent,
  app,
  createCategory,
  createProduct,
  customerAgent,
  line,
  orderBody,
  request,
  useTestDb,
} from './helpers/index.js';

useTestDb();

let destroySpy;
let destroyManySpy;
beforeEach(() => {
  destroySpy = jest.spyOn(uploadService, 'destroy').mockResolvedValue(undefined);
  destroyManySpy = jest.spyOn(uploadService, 'destroyMany').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

const destroyedIds = () => [...destroySpy.mock.calls.map((c) => c[0]), ...destroyManySpy.mock.calls.flatMap((c) => [].concat(c[0]))].filter(Boolean);
const withImages = (extra = {}) =>
  createProduct({ images: [{ url: 'https://res.cloudinary.com/x/a.jpg', publicId: 'bakery-products/a' }, { url: 'https://res.cloudinary.com/x/b.jpg', publicId: 'bakery-products/b' }], ...extra });

async function orderedProduct() {
  const product = await withImages({ stock: 20 });
  const { agent, user } = await customerAgent();
  await addToCart(agent, product, 1);
  const res = await agent.post('/api/orders').send(orderBody());
  expect(res.status).toBe(201);
  return { product, agent, user, order: res.body.data.order };
}

describe('DELETE /products/:id', () => {
  test('product never ordered → hard delete: Cloudinary destroyed, reviews deleted, wishlists pulled', async () => {
    const product = await withImages();
    const { user } = await customerAgent();
    await User.updateOne({ _id: user._id }, { $push: { wishlist: product._id } });
    await Review.collection.insertOne({ product: product._id, user: user._id, order: product._id, rating: 5, title: 'Yum', comment: 'Lovely cake here', isHidden: false, createdAt: new Date(), updatedAt: new Date() });
    const { agent } = await adminAgent();
    const res = await agent.delete(`/api/products/${product._id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ message: 'Product deleted', data: { archived: false, product: null } });
    expect(await Product.findById(product._id)).toBeNull();
    expect(destroyedIds().sort()).toEqual(['bakery-products/a', 'bakery-products/b']);
    expect(await Review.countDocuments({ product: product._id })).toBe(0);
    expect((await User.findById(user._id)).wishlist).toHaveLength(0);
  });

  test('Cloudinary failure on hard delete is not fatal', async () => {
    destroySpy.mockRestore();
    destroyManySpy.mockRestore();
    const cdn = jest.spyOn(cloudinary.uploader, 'destroy').mockRejectedValue(new Error('cloudinary down'));
    const product = await withImages();
    const { agent } = await adminAgent();
    const res = await agent.delete(`/api/products/${product._id}`);
    expect(res.status).toBe(200);
    expect(cdn).toHaveBeenCalledTimes(2);
    expect(await Product.findById(product._id)).toBeNull();
  });

  test('product in an order → archived: images kept (no destroy), reviews kept, wishlists pulled, idempotent', async () => {
    const { product, user, agent: customer, order } = await orderedProduct();
    await User.updateOne({ _id: user._id }, { $push: { wishlist: product._id } });
    await Review.collection.insertOne({ product: product._id, user: user._id, order: order._id, rating: 4, title: 'Nice', comment: 'Very good cake', isHidden: false, createdAt: new Date(), updatedAt: new Date() });
    const { agent } = await adminAgent();
    const res = await agent.delete(`/api/products/${product._id}`);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Product archived (it appears in past orders)');
    expect(res.body.data).toMatchObject({ archived: true, product: { _id: String(product._id), isArchived: true, isActive: false } });
    expect(destroySpy).not.toHaveBeenCalled();
    expect(destroyManySpy).not.toHaveBeenCalled();
    const db = await Product.findById(product._id).lean();
    expect(db).toMatchObject({ isArchived: true, isActive: false, isFeatured: false });
    expect(db.images).toHaveLength(2);
    expect(db.archivedAt).toBeInstanceOf(Date);
    expect(await Review.countDocuments({ product: product._id })).toBe(1);
    expect((await User.findById(user._id)).wishlist).toHaveLength(0);
    // idempotent; archivedAt preserved
    const again = await agent.delete(`/api/products/${product._id}`);
    expect(again.status).toBe(200);
    expect(again.body.data.archived).toBe(true);
    expect((await Product.findById(product._id).lean()).archivedAt.getTime()).toBe(db.archivedAt.getTime());
    expect(destroyManySpy).not.toHaveBeenCalled();
    // order snapshot still renders
    const o = await customer.get(`/api/orders/${order._id}`);
    expect(o.status).toBe(200);
    expect(o.body.data.order.items[0].name).toBe(product.name);
  });

  test('archived product is invisible publicly (and to admin detail), unavailable in cart/quote/merge/reorder', async () => {
    const { product, agent: customer, order } = await orderedProduct();
    const { agent: admin } = await adminAgent();
    await admin.delete(`/api/products/${product._id}`);
    expect((await request(app).get(`/api/products/${product._id}`)).status).toBe(404);
    expect((await admin.get(`/api/products/${product.slug}`)).status).toBe(404);
    const list = await request(app).get('/api/products');
    expect(list.body.data.map((p) => p._id)).not.toContain(String(product._id));
    const add = await customer.post('/api/cart/items').send(line(product, 1));
    expect(add.status).toBe(404);
    const q = await request(app).post('/api/cart/quote').send({ items: [line(product, 1)] });
    expect(q.body.data.skipped[0]).toMatchObject({ reason: 'PRODUCT_UNAVAILABLE' });
    const m = await customer.post('/api/cart/merge').send({ items: [line(product, 1)] });
    expect(m.body.data.mergeReport.skipped[0]).toMatchObject({ reason: 'PRODUCT_UNAVAILABLE' });
    const r = await customer.post(`/api/orders/${order._id}/reorder`);
    expect(r.status).toBe(200);
    expect(r.body.data.skipped[0]).toMatchObject({ reason: 'PRODUCT_UNAVAILABLE' });
    // admin list: hidden by default, shown with status=archived
    const all = await admin.get('/api/admin/products');
    expect(JSON.stringify(all.body.data)).not.toContain(String(product._id));
    const arch = await admin.get('/api/admin/products?status=archived');
    expect(JSON.stringify(arch.body.data)).toContain(String(product._id));
  });

  test('archived product excluded from low-stock counts', async () => {
    const { product } = await orderedProduct();
    await Product.updateOne({ _id: product._id }, { $set: { stock: 1 } });
    const { agent: admin } = await adminAgent();
    const before = (await admin.get('/api/admin/stats')).body.data;
    expect(before.kpis.lowStockCount).toBe(1);
    expect(before.lowStock.map((p) => String(p._id))).toContain(String(product._id));
    await admin.delete(`/api/products/${product._id}`);
    const after = (await admin.get('/api/admin/stats')).body.data;
    expect(after.kpis.lowStockCount).toBe(0);
    expect(after.lowStock.map((p) => String(p._id))).not.toContain(String(product._id));
    const lowList = await admin.get('/api/admin/products?lowStock=true');
    expect(JSON.stringify(lowList.body.data)).not.toContain(String(product._id));
  });

  test('PATCH /products/:id/restore: unarchives but stays inactive; non-archived → 409 PRODUCT_NOT_ARCHIVED', async () => {
    const { product } = await orderedProduct();
    const { agent } = await adminAgent();
    expect((await agent.patch(`/api/products/${product._id}/restore`)).body.error?.code).toBe('PRODUCT_NOT_ARCHIVED');
    await agent.delete(`/api/products/${product._id}`);
    const res = await agent.patch(`/api/products/${product._id}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.data.product).toMatchObject({ isArchived: false, isActive: false });
    expect((await agent.patch('/api/products/6760b0000000000000000001/restore')).status).toBe(404);
    const { agent: c } = await customerAgent();
    expect((await c.patch(`/api/products/${product._id}/restore`)).status).toBe(403);
  });
});

describe('DELETE /categories/:id', () => {
  test('409 CATEGORY_HAS_PRODUCTS counts archived products; no cascade; image destroyed only on success', async () => {
    const cat = await createCategory({ image: { url: 'https://res.cloudinary.com/x/c.jpg', publicId: 'bakery-products/categories/c' } });
    const archived = await createProduct({ category: cat._id, isArchived: true, isActive: false });
    const { agent } = await adminAgent();
    const res = await agent.delete(`/api/categories/${cat._id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CATEGORY_HAS_PRODUCTS');
    expect(res.body.error.details[0]).toMatchObject({ field: 'products', count: 1, archivedCount: 1 });
    expect(res.body.error.details[0].message).toMatch(/1 archived/);
    expect(await Category.findById(cat._id)).not.toBeNull();
    expect(await Product.findById(archived._id)).not.toBeNull();
    expect(destroySpy).not.toHaveBeenCalled();
    // reassign the archived product, then delete succeeds and destroys the image
    const other = await createCategory();
    expect((await agent.patch(`/api/products/${archived._id}`).send({ category: String(other._id) })).status).toBe(200);
    const ok = await agent.delete(`/api/categories/${cat._id}`);
    expect(ok.status).toBe(200);
    expect(destroyedIds()).toContain('bakery-products/categories/c');
  });

  test('plural message with 3 products', async () => {
    const cat = await createCategory();
    await createProduct({ category: cat._id });
    await createProduct({ category: cat._id });
    await createProduct({ category: cat._id, isArchived: true, isActive: false });
    const { agent } = await adminAgent();
    const res = await agent.delete(`/api/categories/${cat._id}`);
    expect(res.body.error.message).toBe('Move or delete the 3 products in this category first');
    expect(res.body.error.details[0]).toMatchObject({ count: 3, archivedCount: 1, message: '3 products use this category (1 archived)' });
  });
});
