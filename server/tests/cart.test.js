import { describe, expect, test } from '@jest/globals';
import Coupon from '../src/models/Coupon.js';
import Product from '../src/models/Product.js';
import {
  addToCart, app, createCoupon, createProduct, customerAgent, line, request, useTestDb,
} from './helpers/index.js';

useTestDb();

async function workedExampleCart() {
  const cake = await createProduct({
    name: 'Belgian Chocolate Truffle Cake', variants: [{ label: '500g', price: 900 }, { label: '1kg', price: 1500 }],
    flavors: ['Dark Chocolate'], allowsInscription: true, leadTimeHours: 24, stock: 8,
  });
  const croissant = await createProduct({ name: 'Butter Croissant', variants: [{ label: 'Single', price: 150 }], stock: 40 });
  const c = await customerAgent();
  await addToCart(c.agent, cake, 1, 1, { flavor: 'Dark Chocolate', inscription: 'Happy Birthday Aama!' });
  await addToCart(c.agent, croissant, 2);
  return { ...c, cake, croissant };
}

describe('cart pricing over HTTP', () => {
  test('worked example via API: subtotal 1800, WELCOME10 → total 1981, lead time 24', async () => {
    await createCoupon({ code: 'WELCOME10', type: 'percentage', value: 10 });
    const { agent } = await workedExampleCart();
    const res = await agent.post('/api/cart/coupon').send({ code: 'welcome10' });
    expect(res.status).toBe(200);
    const { cart } = res.body.data;
    expect(cart.pricing).toMatchObject({ subtotal: 1800, discount: 180, taxableAmount: 1620, tax: 211, deliveryFee: 150, total: 1981 });
    expect(cart.itemCount).toBe(3);
    expect(cart.leadTimeHours).toBe(24);
    expect(cart.coupon.code).toBe('WELCOME10');
    const pickup = await agent.get('/api/cart?fulfillmentType=pickup');
    expect(pickup.body.data.cart.pricing).toMatchObject({ deliveryFee: 0, total: 1831 });
  });

  test('client-sent prices / totals are ignored', async () => {
    const product = await createProduct({ variants: [{ label: 'Single', price: 150 }] });
    const { agent } = await customerAgent();
    const res = await agent.post('/api/cart/items').send({ ...line(product, 2), unitPrice: 1, price: 1, lineTotal: 2, total: 2 });
    expect(res.status).toBe(200);
    expect(res.body.data.cart.items[0].unitPrice).toBe(150);
    expect(res.body.data.cart.pricing.subtotal).toBe(300);
  });

  test('price change in DB is reflected on next read (server always reprices)', async () => {
    const product = await createProduct({ variants: [{ label: 'Single', price: 150 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 2);
    await Product.updateOne({ _id: product._id, 'variants._id': product.variants[0]._id }, { $set: { 'variants.$.price': 200 } });
    expect((await agent.get('/api/cart')).body.data.cart.pricing.subtotal).toBe(400);
  });

  test.each([
    ['zero', 0], ['negative', -1], ['fractional', 1.5], ['huge', 1e9], ['above 20', 21], ['string', '2'],
  ])('quantity %s → 400 VALIDATION_ERROR', async (_n, quantity) => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const res = await agent.post('/api/cart/items').send({ ...line(product), quantity });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.some((d) => d.field === 'quantity')).toBe(true);
  });

  test('PATCH quantity negative / zero rejected', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    const cart = await addToCart(agent, product, 1);
    for (const q of [0, -5]) {
      // eslint-disable-next-line no-await-in-loop
      expect((await agent.patch(`/api/cart/items/${cart.items[0]._id}`).send({ quantity: q })).status).toBe(400);
    }
  });

  test('identical lines are summed; sum > 20 → 400 MAX_QUANTITY_EXCEEDED', async () => {
    const product = await createProduct({ stock: 100 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 15);
    const res = await agent.post('/api/cart/items').send(line(product, 6));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MAX_QUANTITY_EXCEEDED');
    const ok = await agent.post('/api/cart/items').send(line(product, 5));
    expect(ok.body.data.cart.items).toHaveLength(1);
    expect(ok.body.data.cart.items[0].quantity).toBe(20);
  });

  test('stock soft check across lines → 409 INSUFFICIENT_STOCK with available', async () => {
    const product = await createProduct({ stock: 3 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 2, 0);
    const res = await agent.post('/api/cart/items').send(line(product, 2, 1));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.details[0].available).toBe(1);
  });

  test('inactive / deleted product → 404 PRODUCT_NOT_FOUND; foreign variant → 400 VARIANT_NOT_FOUND', async () => {
    const a = await createProduct({ isActive: false });
    const b = await createProduct();
    const { agent } = await customerAgent();
    expect((await agent.post('/api/cart/items').send(line(a))).body.error.code).toBe('PRODUCT_NOT_FOUND');
    const res = await agent.post('/api/cart/items').send({ ...line(b), variantId: String(a.variants[0]._id) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VARIANT_NOT_FOUND');
  });

  test('options & inscription rules (INVALID_OPTION, INSCRIPTION_NOT_ALLOWED, <> rejected, 60 chars)', async () => {
    const cake = await createProduct({ flavors: ['Vanilla'], allowsInscription: true });
    const bread = await createProduct();
    const { agent } = await customerAgent();
    expect((await agent.post('/api/cart/items').send(line(cake))).body.error.code).toBe('INVALID_OPTION');
    expect((await agent.post('/api/cart/items').send(line(cake, 1, 0, { flavor: 'Mango' }))).body.error.code).toBe('INVALID_OPTION');
    expect((await agent.post('/api/cart/items').send(line(bread, 1, 0, { inscription: 'Hi' }))).body.error.code).toBe('INSCRIPTION_NOT_ALLOWED');
    expect((await agent.post('/api/cart/items').send(line(cake, 1, 0, { flavor: 'Vanilla', inscription: '<script>' }))).status).toBe(400);
    expect((await agent.post('/api/cart/items').send(line(cake, 1, 0, { flavor: 'Vanilla', inscription: 'x'.repeat(61) }))).status).toBe(400);
    expect((await agent.post('/api/cart/items').send(line(cake, 1, 0, { flavor: 'Vanilla', inscription: 'x'.repeat(60) }))).status).toBe(200);
  });

  test('product deactivated after adding → removed on read and reported in removedItems', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await Product.updateOne({ _id: product._id }, { isActive: false });
    const { cart } = (await agent.get('/api/cart')).body.data;
    expect(cart.items).toHaveLength(0);
    expect(cart.removedItems[0]).toMatchObject({ productId: String(product._id), reason: 'PRODUCT_UNAVAILABLE' });
  });
});

describe('promo codes', () => {
  async function cartWithSubtotal(subtotal) {
    const product = await createProduct({ variants: [{ label: 'X', price: subtotal }] });
    const c = await customerAgent();
    await addToCart(c.agent, product, 1);
    return c;
  }

  test('valid flat coupon applied', async () => {
    await createCoupon({ code: 'SWEET200', type: 'flat', value: 200, minOrderValue: 1500 });
    const { agent } = await cartWithSubtotal(1500);
    const res = await agent.post('/api/cart/coupon').send({ code: 'SWEET200' });
    expect(res.status).toBe(200);
    expect(res.body.data.cart.pricing.discount).toBe(200);
  });

  test.each([
    ['min spend not met', { minOrderValue: 1500 }, 'COUPON_MIN_ORDER'],
    ['expired', { expiresAt: new Date(Date.now() - 1000) }, 'COUPON_EXPIRED'],
    ['inactive', { isActive: false }, 'COUPON_INACTIVE'],
    ['max uses reached', { maxUses: 3, usedCount: 3 }, 'COUPON_USAGE_LIMIT'],
    ['not started', { startsAt: new Date(Date.now() + 86400000) }, 'COUPON_NOT_STARTED'],
  ])('%s → 400 %s', async (_n, o, code) => {
    await createCoupon({ code: 'SWEET200', type: 'flat', value: 200, ...o });
    const { agent } = await cartWithSubtotal(1200);
    const res = await agent.post('/api/cart/coupon').send({ code: 'SWEET200' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(code);
    const cart = (await agent.get('/api/cart')).body.data.cart;
    expect(cart.coupon).toBeNull();
    expect(cart.pricing.discount).toBe(0);
  });

  test('unknown code → 400 COUPON_NOT_FOUND; empty cart → 400 EMPTY_CART', async () => {
    const { agent } = await cartWithSubtotal(1200);
    expect((await agent.post('/api/cart/coupon').send({ code: 'NOPE99' })).body.error.code).toBe('COUPON_NOT_FOUND');
    await createCoupon({ code: 'WELCOME10' });
    const { agent: empty } = await customerAgent();
    const res = await empty.post('/api/cart/coupon').send({ code: 'WELCOME10' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('EMPTY_CART');
  });

  test('stored coupon that becomes invalid (item removed below min) is dropped with couponError', async () => {
    await createCoupon({ code: 'SWEET200', type: 'flat', value: 200, minOrderValue: 1500 });
    const big = await createProduct({ variants: [{ label: 'X', price: 1000 }] });
    const small = await createProduct({ variants: [{ label: 'Y', price: 600 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, big, 1);
    const cart = await addToCart(agent, small, 1);
    expect((await agent.post('/api/cart/coupon').send({ code: 'SWEET200' })).status).toBe(200);
    const smallLine = cart.items.find((i) => i.product._id === String(small._id));
    const res = await agent.delete(`/api/cart/items/${smallLine._id}`);
    expect(res.body.data.cart.coupon).toBeNull();
    expect(res.body.data.cart.couponError.code).toBe('COUPON_MIN_ORDER');
  });

  test('POST /coupons/validate preview (customer)', async () => {
    await createCoupon({ code: 'SWEET200', type: 'flat', value: 200, minOrderValue: 1500 });
    const { agent } = await customerAgent();
    const ok = await agent.post('/api/coupons/validate').send({ code: 'SWEET200', subtotal: 1600 });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ valid: true, discount: 200 });
    const low = await agent.post('/api/coupons/validate').send({ code: 'SWEET200', subtotal: 1200 });
    expect(low.status).toBe(400);
    expect(low.body.error.code).toBe('COUPON_MIN_ORDER');
    expect(low.body.error.details[0].minOrderValue).toBe(1500);
  });
});

describe('guest quote & merge', () => {
  test('POST /cart/quote is public, prices from DB, reports invalid lines, invalid coupon is non-fatal', async () => {
    const product = await createProduct({ variants: [{ label: 'Single', price: 150 }] });
    const gone = await createProduct({ isActive: false });
    const res = await request(app).post('/api/cart/quote').send({
      items: [{ ...line(product, 2), unitPrice: 1 }, line(gone)], couponCode: 'NOPE99', fulfillmentType: 'pickup',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.cart.pricing).toMatchObject({ subtotal: 300, total: 339 });
    expect(res.body.data.cart.items[0]).toMatchObject({ _id: null, index: 0 });
    // v1.1 §7.9: skipped entries carry the product name
    expect(res.body.data.skipped).toEqual([{ index: 1, productId: String(gone._id), name: gone.name, reason: 'PRODUCT_UNAVAILABLE' }]);
    expect(res.body.data.cart.couponError.code).toBe('COUPON_NOT_FOUND');
  });

  test('merge sums with existing lines, caps to stock (OUT_OF_STOCK) and skips invalid lines', async () => {
    const product = await createProduct({ stock: 5 });
    const gone = await createProduct({ isActive: false });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 2);
    const res = await agent.post('/api/cart/merge').send({ items: [line(product, 4), line(gone)] });
    expect(res.status).toBe(200);
    const { cart, mergeReport } = res.body.data;
    expect(cart.items[0].quantity).toBe(5);
    expect(mergeReport.adjusted[0]).toMatchObject({ requested: 6, granted: 5, reason: 'OUT_OF_STOCK' });
    expect(mergeReport.skipped[0]).toMatchObject({ index: 1, reason: 'PRODUCT_UNAVAILABLE' });
  });

  test('v1.1: skipped entry for a product that no longer exists has name null', async () => {
    const product = await createProduct();
    const res = await request(app).post('/api/cart/quote').send({ items: [{ ...line(product), productId: '6760b00000000000000000ff' }] });
    expect(res.status).toBe(200);
    expect(res.body.data.skipped).toEqual([{ index: 0, productId: '6760b00000000000000000ff', name: null, reason: 'PRODUCT_UNAVAILABLE' }]);
  });

  test('merge line capped at 20 is reported with reason MAX_QUANTITY_EXCEEDED', async () => {
    const product = await createProduct({ stock: 100 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 15);
    const res = await agent.post('/api/cart/merge').send({ items: [line(product, 10)] });
    expect(res.status).toBe(200);
    expect(res.body.data.cart.items[0].quantity).toBe(20);
    expect(res.body.data.mergeReport.adjusted).toEqual([
      expect.objectContaining({ productId: String(product._id), requested: 25, granted: 20, reason: 'MAX_QUANTITY_EXCEEDED' }),
    ]);
  });

  test('merge with quantity 0 / negative rejected (400)', async () => {
    const product = await createProduct();
    const { agent } = await customerAgent();
    expect((await agent.post('/api/cart/merge').send({ items: [line(product, -3)] })).status).toBe(400);
  });

  test('coupon usage counters are not touched by cart operations', async () => {
    await createCoupon({ code: 'WELCOME10', maxUses: 1 });
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await agent.post('/api/cart/coupon').send({ code: 'WELCOME10' });
    expect((await Coupon.findOne({ code: 'WELCOME10' })).usedCount).toBe(0);
  });
});

describe('concurrency on the cart document', () => {
  test('two parallel "add to cart" requests for different products both persist (no lost update / 500)', async () => {
    const a = await createProduct();
    const b = await createProduct();
    const { agent } = await customerAgent();
    await agent.get('/api/cart'); // cart exists
    const [r1, r2] = await Promise.all([agent.post('/api/cart/items').send(line(a, 1)), agent.post('/api/cart/items').send(line(b, 1))]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const cart = (await agent.get('/api/cart')).body.data.cart;
    expect(cart.items).toHaveLength(2);
  });

  test('parallel increments of the same line are not lost', async () => {
    const a = await createProduct({ stock: 50 });
    const { agent } = await customerAgent();
    await addToCart(agent, a, 1);
    const rs = await Promise.all([1, 2, 3].map(() => agent.post('/api/cart/items').send(line(a, 1))));
    rs.forEach((r) => expect(r.status).toBe(200));
    const cart = (await agent.get('/api/cart')).body.data.cart;
    expect(cart.items[0].quantity).toBe(4);
  });
});
