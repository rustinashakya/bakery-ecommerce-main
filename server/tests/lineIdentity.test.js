// v1.2 — cart line identity (SPEC §17.5): productId|variantId|flavor|sponge|frosting|normalizedInscription
import { lineKey, normalizeInscription } from '../src/services/cart.service.js';
import { app, createProduct, customerAgent, line, orderBody, request, useTestDb } from './helpers/index.js';

useTestDb();

const cakeFactory = () =>
  createProduct({
    allowsInscription: true,
    flavors: ['Chocolate', 'Vanilla'],
    stock: 50,
    variants: [{ label: '1kg', price: 1500 }, { label: '2kg', price: 2800 }],
  });
const L = (cake, qty, inscription, extra = {}) => line(cake, qty, 0, { flavor: 'Chocolate', inscription, ...extra });

describe('pure helpers', () => {
  test('normalizeInscription trims and collapses whitespace, preserves case', () => {
    expect(normalizeInscription('  Happy \t Birthday\n Aama  ')).toBe('Happy Birthday Aama');
    expect(normalizeInscription(undefined)).toBe('');
  });
  test('lineKey: same normalized → equal; case / variant / option differences → different', () => {
    const base = { productId: 'p', variantId: 'v', flavor: 'Chocolate', inscription: 'Hi  Ram' };
    expect(lineKey(base)).toBe(lineKey({ ...base, inscription: ' Hi Ram ' }));
    expect(lineKey(base)).not.toBe(lineKey({ ...base, inscription: 'hi ram' }));
    expect(lineKey(base)).not.toBe(lineKey({ ...base, variantId: 'v2' }));
    expect(lineKey(base)).not.toBe(lineKey({ ...base, sponge: 'Vanilla' }));
    expect(lineKey({ productId: 'p', variantId: 'v' })).toBe(lineKey({ productId: 'p', variantId: 'v', flavor: '', inscription: '  ' }));
  });
});

describe('POST /cart/items', () => {
  test('same cake, different inscriptions → 2 lines; normalized duplicate merges and stores normalized text', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(L(cake, 1, 'Happy Birthday Aama'));
    let res = await agent.post('/api/cart/items').send(L(cake, 1, 'Happy Birthday Ram'));
    expect(res.body.data.cart.items).toHaveLength(2);
    res = await agent.post('/api/cart/items').send(L(cake, 2, '  Happy   Birthday Aama '));
    const items = res.body.data.cart.items;
    expect(items).toHaveLength(2);
    const aama = items.find((i) => i.inscription === 'Happy Birthday Aama');
    expect(aama.quantity).toBe(3);
    expect(res.body.data.cart.pricing.subtotal).toBe(4 * 1500);
  });

  test('stored inscription is the normalized form', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    const res = await agent.post('/api/cart/items').send(L(cake, 1, ' Love \n you '));
    expect(res.body.data.cart.items[0].inscription).toBe('Love you');
  });

  test('case difference → separate lines; different flavor/variant → separate lines', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(L(cake, 1, 'Hi Ram'));
    await agent.post('/api/cart/items').send(L(cake, 1, 'hi ram'));
    await agent.post('/api/cart/items').send(L(cake, 1, 'Hi Ram', { flavor: 'Vanilla' }));
    const res = await agent.post('/api/cart/items').send(line(cake, 1, 1, { flavor: 'Chocolate', inscription: 'Hi Ram' }));
    expect(res.body.data.cart.items).toHaveLength(4);
  });

  test('merged line still capped at 20 → MAX_QUANTITY_EXCEEDED', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(L(cake, 15, 'A B'));
    const res = await agent.post('/api/cart/items').send(L(cake, 6, 'A  B'));
    expect([res.status, res.body.error.code]).toEqual([400, 'MAX_QUANTITY_EXCEEDED']);
  });
});

describe('merge / quote / reorder use the same key', () => {
  test('merge: distinct inscriptions stay separate; whitespace variants merge into the existing server line', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(L(cake, 1, 'Happy Birthday Aama'));
    const res = await agent.post('/api/cart/merge').send({
      items: [L(cake, 1, ' Happy  Birthday Aama'), L(cake, 1, 'Happy Birthday Ram'), L(cake, 1, 'Happy Birthday Ram ')],
    });
    expect(res.status).toBe(200);
    const items = res.body.data.cart.items;
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.inscription === 'Happy Birthday Aama').quantity).toBe(2);
    expect(items.find((i) => i.inscription === 'Happy Birthday Ram').quantity).toBe(2);
  });

  test('quote: distinct lines stay distinct; identical normalized lines are priced as one line', async () => {
    const cake = await cakeFactory();
    const res = await request(app)
      .post('/api/cart/quote')
      .send({ items: [L(cake, 1, 'Aama'), L(cake, 1, 'Ram'), L(cake, 2, ' Aama ')], fulfillmentType: 'pickup' });
    expect(res.status).toBe(200);
    const items = res.body.data.cart.items;
    expect(items.map((i) => i.inscription).sort()).toEqual(['Aama', 'Ram']);
    expect(items.find((i) => i.inscription === 'Aama').quantity).toBe(3);
    expect(res.body.data.cart.pricing.subtotal).toBe(4 * 1500);
  });

  test('reorder: keeps different-inscription lines separate and merges into an identical existing line', async () => {
    const cake = await cakeFactory();
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(L(cake, 1, 'Happy Birthday Aama'));
    await agent.post('/api/cart/items').send(L(cake, 1, 'Happy Birthday Ram'));
    const created = await agent.post('/api/orders').send(orderBody());
    expect(created.status).toBe(201);
    expect(created.body.data.order.items).toHaveLength(2);
    // cart is now empty; put one identical line back first
    await agent.post('/api/cart/items').send(L(cake, 1, 'Happy  Birthday Aama'));
    const re = await agent.post(`/api/orders/${created.body.data.order._id}/reorder`);
    expect(re.status).toBe(200);
    const items = re.body.data.cart.items;
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.inscription === 'Happy Birthday Aama').quantity).toBe(2);
    expect(items.find((i) => i.inscription === 'Happy Birthday Ram').quantity).toBe(1);
  });

  test('order items snapshot inscription + dietary tags per line', async () => {
    const cake = await createProduct({ allowsInscription: true, dietaryTags: ['Eggless'], allergens: ['Gluten'], stock: 10 });
    const { agent } = await customerAgent();
    await agent.post('/api/cart/items').send(line(cake, 1, 0, { inscription: 'Happy Birthday Aama' }));
    const res = await agent.post('/api/orders').send(orderBody());
    expect(res.status).toBe(201);
    expect(res.body.data.order.items[0]).toMatchObject({ inscription: 'Happy Birthday Aama', dietaryTags: ['Eggless'], allergens: ['Gluten'] });
  });
});
