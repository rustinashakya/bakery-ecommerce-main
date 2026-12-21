// v1.2 — free-delivery threshold on the (subtotal − discount) basis, coupon edge cases,
// pricesIncludeTax math and eSewa amount mapping (SPEC §17.3, contract §7.6 / §7.9).
import { jest } from '@jest/globals';
import { computePricing, esewaAmounts } from '../src/services/pricing.service.js';
import { esewaService } from '../src/services/esewa.service.js';
import {
  addToCart,
  adminAgent,
  app,
  createCoupon,
  createProduct,
  customerAgent,
  line,
  orderBody,
  request,
  useTestDb,
} from './helpers/index.js';

useTestDb();

const L = (unitPrice, quantity = 1) => [{ unitPrice, quantity }];

describe('computePricing threshold edges (pure)', () => {
  test.each([
    [1999, 150, 1],
    [2000, 0, 0],
    [2001, 0, 0],
  ])('taxable %i → delivery fee %i, amountToFree %i', (amount, fee, toFree) => {
    const p = computePricing({ lines: L(amount), fulfillmentType: 'delivery' });
    expect(p.deliveryFee).toBe(fee);
    expect(p.amountToFreeDelivery).toBe(toFree);
  });

  test('basis is subtotal − discount: 2100 with 10% coupon (taxable 1890) pays delivery', () => {
    const p = computePricing({ lines: L(2100), coupon: { type: 'percentage', value: 10 }, fulfillmentType: 'delivery' });
    expect(p).toMatchObject({ subtotal: 2100, discount: 210, taxableAmount: 1890, deliveryFee: 150, amountToFreeDelivery: 110 });
  });

  test('null threshold = never free; pickup never has a fee', () => {
    const p = computePricing({ lines: L(50000), settings: { freeDeliveryThreshold: null } });
    expect(p).toMatchObject({ deliveryFee: 150, freeDeliveryThreshold: null, amountToFreeDelivery: 0 });
    expect(computePricing({ lines: L(100), fulfillmentType: 'pickup' }).deliveryFee).toBe(0);
  });

  test('pricesIncludeTax: tax extracted, total = taxable + delivery; eSewa amount = taxable − tax', () => {
    const settings = { pricesIncludeTax: true };
    const p = computePricing({ lines: [{ unitPrice: 1500, quantity: 1 }, { unitPrice: 150, quantity: 2 }], coupon: { type: 'percentage', value: 10 }, fulfillmentType: 'delivery', settings });
    // taxable 1620; tax = round(1620×0.13/1.13) = 186; total = 1620 + 150
    expect(p).toMatchObject({ subtotal: 1800, discount: 180, taxableAmount: 1620, tax: 186, deliveryFee: 150, total: 1770, pricesIncludeTax: true });
    const a = esewaAmounts(p);
    expect(a).toEqual({ amount: 1434, taxAmount: 186, deliveryCharge: 150, serviceCharge: 0, total: 1770 });
    expect(a.amount + a.taxAmount + a.serviceCharge + a.deliveryCharge).toBe(a.total);
  });

  test('exclusive eSewa mapping invariant holds (worked example 1981)', () => {
    const p = computePricing({ lines: [{ unitPrice: 1500, quantity: 1 }, { unitPrice: 150, quantity: 2 }], coupon: { type: 'percentage', value: 10 }, fulfillmentType: 'delivery' });
    const a = esewaAmounts(p);
    expect(a).toEqual({ amount: 1620, taxAmount: 211, deliveryCharge: 150, serviceCharge: 0, total: 1981 });
  });

  test('inclusive invariant holds over a range of amounts and rates', () => {
    for (const taxRate of [0.13, 0.1, 0.0725, 0]) {
      for (let amt = 1; amt < 5000; amt += 97) {
        const p = computePricing({ lines: L(amt), settings: { pricesIncludeTax: true, taxRate } });
        const a = esewaAmounts(p);
        expect(a.amount + a.taxAmount + a.deliveryCharge).toBe(p.total);
        expect(a.amount).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('cart HTTP: threshold & coupon edges', () => {
  const product = () => createProduct({ stock: 100, variants: [{ label: 'Unit', price: 1 }, { label: 'Hundred', price: 100 }, { label: 'K', price: 1000 }] });

  test('just below / at / above threshold via cart quantities', async () => {
    const p = await product();
    const { agent } = await customerAgent();
    await addToCart(agent, p, 1, 2); // 1000
    await addToCart(agent, p, 9, 1); // 900  → 1900
    let cart = await addToCart(agent, p, 19, 0); // 19 → 1919
    expect(cart.pricing).toMatchObject({ subtotal: 1919, deliveryFee: 150, amountToFreeDelivery: 81 });
    const hundreds = cart.items.find((i) => i.unitPrice === 100);
    cart = (await agent.patch(`/api/cart/items/${hundreds._id}`).send({ quantity: 10 })).body.data.cart;
    expect(cart.pricing.subtotal).toBe(2019);
    expect(cart.pricing.deliveryFee).toBe(0);
  });

  test('coupon pushes taxable below threshold → delivery fee comes back; removing coupon restores free', async () => {
    await createCoupon({ code: 'TENOFF', type: 'flat', value: 100 });
    const p = await product();
    const { agent } = await customerAgent();
    await addToCart(agent, p, 2, 2); // 2000 → free
    let cart = (await agent.get('/api/cart')).body.data.cart;
    expect(cart.pricing.deliveryFee).toBe(0);
    cart = (await agent.post('/api/cart/coupon').send({ code: 'tenoff' })).body.data.cart;
    expect(cart.pricing).toMatchObject({ subtotal: 2000, discount: 100, taxableAmount: 1900, deliveryFee: 150, amountToFreeDelivery: 100 });
    expect(cart.pricing.total).toBe(1900 + 247 + 150);
    cart = (await agent.delete('/api/cart/coupon')).body.data.cart;
    expect(cart.pricing.deliveryFee).toBe(0);
  });

  test('order placement uses the same basis (delivery order with coupon below threshold pays fee)', async () => {
    await createCoupon({ code: 'TENOFF', type: 'flat', value: 100 });
    const p = await product();
    const { agent } = await customerAgent();
    await addToCart(agent, p, 2, 2);
    await agent.post('/api/cart/coupon').send({ code: 'TENOFF' });
    const res = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery' }));
    expect(res.status).toBe(201);
    expect(res.body.data.order.pricing).toMatchObject({ taxableAmount: 1900, deliveryFee: 150, total: 2297 });
  });

  test('below-minimum coupon → 400 COUPON_MIN_ORDER; expired → 400 COUPON_EXPIRED; unknown → 400 COUPON_NOT_FOUND', async () => {
    await createCoupon({ code: 'BIG500', type: 'flat', value: 200, minOrderValue: 3000 });
    await createCoupon({ code: 'OLDONE', expiresAt: new Date(Date.now() - 1000), startsAt: new Date(Date.now() - 86400000 * 3) });
    const p = await product();
    const { agent } = await customerAgent();
    await addToCart(agent, p, 2, 2);
    const min = await agent.post('/api/cart/coupon').send({ code: 'BIG500' });
    expect([min.status, min.body.error.code]).toEqual([400, 'COUPON_MIN_ORDER']);
    const exp = await agent.post('/api/cart/coupon').send({ code: 'OLDONE' });
    expect([exp.status, exp.body.error.code]).toEqual([400, 'COUPON_EXPIRED']);
    const nf = await agent.post('/api/cart/coupon').send({ code: 'NOPE99' });
    expect([nf.status, nf.body.error.code]).toEqual([400, 'COUPON_NOT_FOUND']);
  });

  test.each([[''], ['   '], ['\t\n'], [undefined]])('whitespace / empty / missing code %j → 400 VALIDATION_ERROR on field code', async (code) => {
    const p = await product();
    const { agent } = await customerAgent();
    await addToCart(agent, p, 1, 2);
    const res = await agent.post('/api/cart/coupon').send(code === undefined ? {} : { code });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain('code');
  });

  test('quote: whitespace couponCode treated as absent (no couponError); invalid coupon reported, not an error', async () => {
    await createCoupon({ code: 'BIG500', type: 'flat', value: 200, minOrderValue: 3000 });
    const p = await product();
    const ws = await request(app).post('/api/cart/quote').send({ items: [line(p, 2, 2)], couponCode: '   ' });
    expect(ws.status).toBe(200);
    expect(ws.body.data.cart.couponError ?? null).toBeNull();
    expect(ws.body.data.cart.pricing.deliveryFee).toBe(0);
    const min = await request(app).post('/api/cart/quote').send({ items: [line(p, 2, 2)], couponCode: 'BIG500' });
    expect(min.status).toBe(200);
    expect(JSON.stringify(min.body.data.cart.couponError)).toContain('COUPON_MIN_ORDER');
    expect(min.body.data.cart.pricing.discount).toBe(0);
  });

  test('coupon that becomes below-minimum after removing items is dropped from pricing', async () => {
    await createCoupon({ code: 'MIN2K', type: 'flat', value: 300, minOrderValue: 2000 });
    const p = await product();
    const { agent } = await customerAgent();
    let cart = await addToCart(agent, p, 2, 2);
    cart = (await agent.post('/api/cart/coupon').send({ code: 'MIN2K' })).body.data.cart;
    expect(cart.pricing.discount).toBe(300);
    cart = (await agent.patch(`/api/cart/items/${cart.items[0]._id}`).send({ quantity: 1 })).body.data.cart;
    expect(cart.pricing.discount).toBe(0);
    expect(cart.couponError).toBeTruthy();
  });
});

describe('eSewa amounts with pricesIncludeTax (HTTP)', () => {
  test('order create payment fields satisfy amount + tax + delivery = total for inclusive pricing', async () => {
    jest.spyOn(esewaService, 'checkEsewaStatus').mockResolvedValue({ status: 'COMPLETE' });
    const { agent: admin } = await adminAgent();
    await admin.put('/api/admin/settings').send({ pricesIncludeTax: true });
    const p = await createProduct({ stock: 10, variants: [{ label: '1kg', price: 1500 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, p, 1);
    const res = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery', paymentMethod: 'eSewa' }));
    expect(res.status).toBe(201);
    const { pricing } = res.body.data.order;
    // tax = round(1500 × .13 / 1.13) = 173; total = 1500 + 150
    expect(pricing).toMatchObject({ pricesIncludeTax: true, taxableAmount: 1500, tax: 173, deliveryFee: 150, total: 1650 });
    const f = res.body.data.payment.fields;
    expect(f).toMatchObject({ amount: '1327', tax_amount: '173', product_delivery_charge: '150', product_service_charge: '0', total_amount: '1650' });
    expect(Number(f.amount) + Number(f.tax_amount) + Number(f.product_delivery_charge) + Number(f.product_service_charge)).toBe(Number(f.total_amount));
    expect(f.signature).toBe(esewaService.generateSignature(f));
    expect(res.body.data.payment).toHaveProperty('gatewayReachable');
    jest.restoreAllMocks();
  });
});
