// v1.2 — StoreSettings (SPEC §17.2, contract §3A / §13.13 / §13.14)
import Order from '../src/models/Order.js';
import {
  ADDRESS,
  addToCart,
  adminAgent,
  app,
  createProduct,
  customerAgent,
  orderBody,
  placeOrder,
  request,
  useTestDb,
} from './helpers/index.js';

useTestDb();

const put = (agent, body) => agent.put('/api/admin/settings').send(body);
const fields = (res) => (res.body.error?.details || []).map((d) => d.field);

describe('GET /api/settings (public)', () => {
  test('returns defaults with limits & timeZone, no admin-only/internal fields, no-store', async () => {
    const res = await request(app).get('/api/settings');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/no-store/);
    const { settings, limits, timeZone } = res.body.data;
    expect(timeZone).toBe('Asia/Kathmandu');
    expect(limits).toMatchObject({ maxLineQty: 20, maxCartLines: 30, maxAddresses: 5, maxProductImages: 8 });
    expect(settings).toMatchObject({ deliveryFee: 150, freeDeliveryThreshold: 2000, taxRate: 0.13, pricesIncludeTax: false, minDeliveryOrder: 500 });
    for (const k of ['lowStockThreshold', 'slotCapacity', 'updatedBy', 'key', '_id', 'createdAt', '__v']) {
      expect(settings).not.toHaveProperty(k);
    }
  });
});

describe('admin settings RBAC', () => {
  test('anon 401, customer 403 on GET and PUT', async () => {
    expect((await request(app).get('/api/admin/settings')).status).toBe(401);
    expect((await request(app).put('/api/admin/settings').send({ deliveryFee: 100 })).status).toBe(401);
    const { agent } = await customerAgent();
    expect((await agent.get('/api/admin/settings')).status).toBe(403);
    expect((await put(agent, { deliveryFee: 100 })).status).toBe(403);
    expect((await request(app).get('/api/settings')).body.data.settings.deliveryFee).toBe(150);
  });

  test('admin GET has admin-only fields; PUT is partial, records updatedBy, strips unknown/internal keys', async () => {
    const { agent, user } = await adminAgent();
    const g = await agent.get('/api/admin/settings');
    expect(g.status).toBe(200);
    expect(g.body.data.settings).toMatchObject({ lowStockThreshold: 5, slotCapacity: 10, updatedBy: null });
    const res = await put(agent, { freeDeliveryThreshold: 2500, key: 'hack', _id: '6760b0000000000000000001', bogus: 1, contact: { phone: '9841234567' } });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Store settings saved');
    const s = res.body.data.settings;
    expect(s.freeDeliveryThreshold).toBe(2500);
    expect(s.deliveryFee).toBe(150); // untouched
    expect(s.contact).toEqual({ phone: '9841234567', email: '', whatsapp: '' }); // nested merge
    expect(s).not.toHaveProperty('bogus');
    expect(s.updatedBy).toMatchObject({ _id: String(user._id) });
    // nested merge key by key
    const r2 = await put(agent, { contact: { email: 'Shop@Bakery.com' } });
    expect(r2.body.data.settings.contact).toEqual({ phone: '9841234567', email: 'shop@bakery.com', whatsapp: '' });
    // public reflects it immediately
    expect((await request(app).get('/api/settings')).body.data.settings.freeDeliveryThreshold).toBe(2500);
  });
});

describe('PUT /admin/settings validation (zod + merged cross-field rules)', () => {
  let agent;
  beforeEach(async () => {
    ({ agent } = await adminAgent());
  });

  test('overlapping slots → 400 with dotted field path and "Overlaps" message', async () => {
    const res = await put(agent, { deliverySlots: ['10:00-12:00', '11:00-13:00'] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const d = res.body.error.details.find((x) => x.field === 'deliverySlots.1');
    expect(d?.message).toMatch(/Overlaps 10:00-12:00/);
  });

  test('touching slots (end == next start) are allowed and stored sorted', async () => {
    const res = await put(agent, { pickupSlots: ['12:00-14:00', '10:00-12:00'] });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.pickupSlots).toEqual(['10:00-12:00', '12:00-14:00']);
  });

  test('bad slot shapes: start >= end, < 30 min, duplicate, bad format, empty list', async () => {
    for (const slots of [['12:00-10:00'], ['10:00-10:20'], ['10:00-12:00', '10:00-12:00'], ['10-12'], [], ['24:00-25:00']]) {
      const res = await put(agent, { deliverySlots: slots });
      expect([slots, res.status]).toEqual([slots, 400]);
    }
  });

  test('freeDeliveryThreshold null is accepted (never free); negative / non-int rejected', async () => {
    const ok = await put(agent, { freeDeliveryThreshold: null });
    expect(ok.status).toBe(200);
    expect(ok.body.data.settings.freeDeliveryThreshold).toBeNull();
    expect((await put(agent, { freeDeliveryThreshold: -1 })).status).toBe(400);
    expect((await put(agent, { freeDeliveryThreshold: 10.5 })).status).toBe(400);
    expect((await put(agent, { freeDeliveryThreshold: '2000' })).status).toBe(400);
  });

  test('both delivery and pickup off → 400 pickupEnabled; turning one off alone is OK', async () => {
    const both = await put(agent, { deliveryEnabled: false, pickupEnabled: false });
    expect(both.status).toBe(400);
    expect(fields(both)).toContain('pickupEnabled');
    expect((await put(agent, { pickupEnabled: false })).status).toBe(200);
    // merged-result check: the stored pickupEnabled=false + new deliveryEnabled=false must fail
    const merged = await put(agent, { deliveryEnabled: false });
    expect(merged.status).toBe(400);
    expect((await request(app).get('/api/settings')).body.data.settings.deliveryEnabled).toBe(true);
  });

  test('v1.3: all three payment methods off → 400 codEnabled; any one left on is OK (merged result)', async () => {
    const all = await put(agent, { esewaEnabled: false, khaltiEnabled: false, codEnabled: false });
    expect(all.status).toBe(400);
    expect(fields(all)).toContain('codEnabled');
    // eSewa + COD off is fine while Khalti is on (v1.2 rule would have rejected this)
    expect((await put(agent, { esewaEnabled: false, codEnabled: false })).status).toBe(200);
    // merged: Khalti is now the last one standing
    expect((await put(agent, { khaltiEnabled: false })).status).toBe(400);
    expect((await put(agent, { codEnabled: true })).status).toBe(200);
    expect((await put(agent, { khaltiEnabled: false })).status).toBe(200);
    expect((await put(agent, { codEnabled: false })).status).toBe(400);
    const pub = (await request(app).get('/api/settings')).body.data.settings;
    expect(pub).toMatchObject({ esewaEnabled: false, khaltiEnabled: false, codEnabled: true });
  });

  test('taxRate: ≤ 4 decimals and 0–0.5', async () => {
    expect((await put(agent, { taxRate: 0.1234 })).status).toBe(200);
    expect((await put(agent, { taxRate: 0.12345 })).status).toBe(400);
    expect((await put(agent, { taxRate: 0.51 })).status).toBe(400);
    expect((await put(agent, { taxRate: -0.01 })).status).toBe(400);
    expect((await put(agent, { taxRate: 0 })).status).toBe(200);
  });

  test('other rules: serviceable cities unique & ≥1 with delivery, cancellable statuses enum, announcement text when enabled', async () => {
    expect((await put(agent, { serviceableCities: ['Kathmandu', 'kathmandu'] })).status).toBe(400);
    expect((await put(agent, { serviceableCities: [] })).status).toBe(400);
    expect((await put(agent, { customerCancellableStatuses: ['Baking'] })).status).toBe(400);
    expect((await put(agent, { customerCancellableStatuses: ['Pending', 'Pending'] })).status).toBe(400);
    const ann = await put(agent, { announcement: { enabled: true, text: '' } });
    expect(ann.status).toBe(400);
    expect(fields(ann)).toContain('announcement.text');
    expect((await put(agent, { announcement: { linkUrl: '//evil.com' } })).status).toBe(400);
    expect((await put(agent, { social: { instagram: 'http://insecure.example' } })).status).toBe(400);
  });
});

describe('settings take effect immediately after PUT', () => {
  test('pricing: deliveryFee / threshold / taxRate / pricesIncludeTax on the next cart read', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct({ variants: [{ label: '1kg', price: 1000 }] });
    const { agent } = await customerAgent();
    let cart = await addToCart(agent, product, 2); // 2000 → free at default threshold
    expect(cart.pricing).toMatchObject({ subtotal: 2000, deliveryFee: 0, tax: 260, total: 2260 });
    await put(admin, { freeDeliveryThreshold: 2500, deliveryFee: 200, taxRate: 0.1 });
    cart = (await agent.get('/api/cart')).body.data.cart;
    expect(cart.pricing).toMatchObject({ subtotal: 2000, deliveryFee: 200, tax: 200, total: 2400, freeDeliveryThreshold: 2500, amountToFreeDelivery: 500 });
    await put(admin, { pricesIncludeTax: true });
    cart = (await agent.get('/api/cart')).body.data.cart;
    // inclusive: tax = round(2000 × 0.1 / 1.1) = 182, total = 2000 + 200
    expect(cart.pricing).toMatchObject({ pricesIncludeTax: true, tax: 182, total: 2200 });
  });

  test('slots: custom pickup slot list is used by /orders/slots and order placement', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct();
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await put(admin, { pickupSlots: ['09:00-11:00', '15:00-17:00'] });
    const slots = await agent.get('/api/orders/slots?fulfillmentType=pickup');
    expect(slots.status).toBe(200);
    expect(JSON.stringify(slots.body.data.dates[3])).toContain('09:00-11:00');
    expect(JSON.stringify(slots.body.data.dates[3])).not.toContain('10:00-12:00');
    const bad = await agent.post('/api/orders').send(orderBody({ timeSlot: '10:00-12:00' }));
    expect(bad.status).toBe(400);
    const ok = await agent.post('/api/orders').send(orderBody({ timeSlot: '15:00-17:00' }));
    expect(ok.status).toBe(201);
  });

  test('slot capacity setting is enforced', async () => {
    const { agent: admin } = await adminAgent();
    await put(admin, { slotCapacity: 1 });
    const product = await createProduct({ stock: 50 });
    const a = await customerAgent();
    expect((await placeOrder(a.agent, product, 1)).status).toBe(201);
    const b = await customerAgent();
    const full = await placeOrder(b.agent, product, 1);
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('SLOT_UNAVAILABLE');
  });

  test('fulfilment / payment toggles → FULFILLMENT_UNAVAILABLE / PAYMENT_METHOD_UNAVAILABLE', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct({ stock: 50, variants: [{ label: 'Big', price: 900 }] });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    await put(admin, { deliveryEnabled: false });
    const d = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery' }));
    expect([d.status, d.body.error?.code]).toEqual([400, 'FULFILLMENT_UNAVAILABLE']);
    expect((await agent.get('/api/orders/slots?fulfillmentType=delivery')).body.error?.code).toBe('FULFILLMENT_UNAVAILABLE');
    await put(admin, { deliveryEnabled: true, codEnabled: false });
    const c = await agent.post('/api/orders').send(orderBody());
    expect([c.status, c.body.error?.code]).toEqual([400, 'PAYMENT_METHOD_UNAVAILABLE']);
  });

  test('serviceable cities: checkout CITY_NOT_SERVICEABLE; address save 400; saved address flagged serviceable:false', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct({ stock: 50, variants: [{ label: 'Big', price: 900 }] });
    const { agent } = await customerAgent();
    const added = await agent.post('/api/auth/addresses').send({ ...ADDRESS, city: 'Bhaktapur' });
    expect(added.status).toBe(201);
    await put(admin, { serviceableCities: ['Kathmandu', 'Lalitpur'] });
    const list = await agent.get('/api/auth/addresses');
    expect(list.body.data.addresses[0]).toMatchObject({ city: 'Bhaktapur', serviceable: false });
    const save = await agent.post('/api/auth/addresses').send({ ...ADDRESS, city: 'Bhaktapur', label: 'Other' });
    expect(save.status).toBe(400);
    expect(fields(save)).toContain('city');
    await addToCart(agent, product, 1);
    const o = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery', address: { ...ADDRESS, city: 'Bhaktapur' } }));
    expect([o.status, o.body.error?.code]).toEqual([400, 'CITY_NOT_SERVICEABLE']);
    const o2 = await agent
      .post('/api/orders')
      .send(orderBody({ fulfillmentType: 'delivery', address: undefined, addressId: list.body.data.addresses[0]._id }));
    expect([o2.status, o2.body.error?.code]).toEqual([400, 'CITY_NOT_SERVICEABLE']);
  });

  test('customerCancellableStatuses: Confirmed becomes cancellable after PUT', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct();
    const { agent } = await customerAgent();
    const order = (await placeOrder(agent, product, 1)).body.data.order;
    expect((await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'Confirmed' })).status).toBe(200);
    expect((await agent.patch(`/api/orders/${order._id}/cancel`).send({})).body.error?.code).toBe('ORDER_NOT_CANCELLABLE');
    await put(admin, { customerCancellableStatuses: ['Pending', 'Confirmed'] });
    const ok = await agent.patch(`/api/orders/${order._id}/cancel`).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.data.order.status).toBe('Cancelled');
  });

  test('customerCancellableStatuses: [] blocks cancelling even Pending', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct();
    const { agent } = await customerAgent();
    const order = (await placeOrder(agent, product, 1)).body.data.order;
    await put(admin, { customerCancellableStatuses: [] });
    expect((await agent.patch(`/api/orders/${order._id}/cancel`).send({})).status).toBe(409);
  });

  test('inscriptionMaxLength: enforced on add after PUT', async () => {
    const { agent: admin } = await adminAgent();
    const cake = await createProduct({ allowsInscription: true });
    const { agent } = await customerAgent();
    const text = 'x'.repeat(30);
    expect((await agent.post('/api/cart/items').send({ productId: String(cake._id), variantId: String(cake.variants[0]._id), quantity: 1, inscription: text })).status).toBe(200);
    await put(admin, { inscriptionMaxLength: 20 });
    const res = await agent.post('/api/cart/items').send({ productId: String(cake._id), variantId: String(cake.variants[0]._id), quantity: 1, inscription: `${text}y` });
    expect(res.status).toBe(400);
    expect(fields(res)).toContain('inscription');
  });
});

describe('existing orders keep their snapshots', () => {
  test('changing fee/threshold/tax/pickupAddress after placement does not change the order', async () => {
    const { agent: admin } = await adminAgent();
    const product = await createProduct({ variants: [{ label: '1kg', price: 1000 }], stock: 20 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const created = await agent.post('/api/orders').send(orderBody({ fulfillmentType: 'delivery' }));
    expect(created.status).toBe(201);
    const pickup = (await placeOrder(agent, product, 1)).body.data.order;
    const before = created.body.data.order;
    expect(before.pricing).toMatchObject({ subtotal: 1000, tax: 130, deliveryFee: 150, total: 1280, taxRate: 0.13, pricesIncludeTax: false });
    expect(pickup.fulfillment.pickupLocation).toBe('Artisan Bakery, Jhamsikhel Road, Lalitpur');
    await put(admin, { deliveryFee: 300, taxRate: 0.2, freeDeliveryThreshold: 500, pricesIncludeTax: true, pickupAddress: 'New Shop, Patan Durbar Square' });
    const after = (await agent.get(`/api/orders/${before._id}`)).body.data.order;
    expect(after.pricing).toEqual(before.pricing);
    expect((await agent.get(`/api/orders/${pickup._id}`)).body.data.order.fulfillment.pickupLocation).toBe('Artisan Bakery, Jhamsikhel Road, Lalitpur');
    const dbOrder = await Order.findById(before._id).lean();
    expect(dbOrder.pricing.total).toBe(1280);
  });
});
