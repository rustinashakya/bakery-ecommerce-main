import { describe, expect, test } from '@jest/globals';
import Order from '../src/models/Order.js';
import Review from '../src/models/Review.js';
import { ADDRESS, adminAgent, createProduct, customerAgent, placeOrder, useTestDb } from './helpers/index.js';

useTestDb();

async function twoCustomersWithOrder() {
  const product = await createProduct({ stock: 20 });
  const a = await customerAgent();
  const b = await customerAgent();
  const res = await placeOrder(a.agent, product, 1);
  expect(res.status).toBe(201);
  return { product, a, b, order: res.body.data.order };
}

describe('order IDOR', () => {
  test('customer B cannot read A\'s order (404, existence not revealed); admin can', async () => {
    const { b, order } = await twoCustomersWithOrder();
    const res = await b.agent.get(`/api/orders/${order._id}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
    const { agent: admin } = await adminAgent();
    expect((await admin.get(`/api/orders/${order._id}`)).status).toBe(200);
  });

  test('customer B cannot cancel or reorder A\'s order', async () => {
    const { b, order } = await twoCustomersWithOrder();
    const cancel = await b.agent.patch(`/api/orders/${order._id}/cancel`).send({});
    expect(cancel.status).toBe(404);
    expect((await Order.findById(order._id)).status).toBe('Pending');
    const reorder = await b.agent.post(`/api/orders/${order._id}/reorder`);
    expect(reorder.status).toBe(404);
  });

  test('B\'s order list never contains A\'s orders', async () => {
    const { b } = await twoCustomersWithOrder();
    const res = await b.agent.get('/api/orders/my');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });

  test('customer B cannot initiate eSewa or reconcile A\'s order', async () => {
    const product = await createProduct({ stock: 20 });
    const a = await customerAgent();
    const b = await customerAgent();
    const res = await placeOrder(a.agent, product, 1, { paymentMethod: 'eSewa' });
    const id = res.body.data.order._id;
    expect((await b.agent.post('/api/payments/esewa/initiate').send({ orderId: id })).status).toBe(404);
    expect((await b.agent.post(`/api/payments/esewa/status/${id}`)).status).toBe(404);
  });

  test('customer order detail hides admin-only fields', async () => {
    const { a, order } = await twoCustomersWithOrder();
    const res = await a.agent.get(`/api/orders/${order._id}`);
    expect(res.body.data.order).not.toHaveProperty('stockDecremented');
    expect(res.body.data.order).not.toHaveProperty('couponCounted');
    expect(res.body.data.order.esewa?.attempts).toBeUndefined();
  });
});

describe('review IDOR', () => {
  test('customer B cannot edit or delete A\'s review (403); admin can delete', async () => {
    const product = await createProduct();
    const a = await customerAgent();
    const b = await customerAgent();
    const review = await Review.create({
      product: product._id, user: a.user._id, order: product._id, rating: 5, title: 'Great', comment: 'Lovely cake, very fresh.', isVerifiedPurchase: true,
    });
    const edit = await b.agent.patch(`/api/reviews/${review._id}`).send({ rating: 1 });
    expect(edit.status).toBe(403);
    expect(edit.body.error.code).toBe('FORBIDDEN');
    const del = await b.agent.delete(`/api/reviews/${review._id}`);
    expect(del.status).toBe(403);
    expect((await Review.findById(review._id)).rating).toBe(5);
    const { agent: admin } = await adminAgent();
    expect((await admin.delete(`/api/reviews/${review._id}`)).status).toBe(200);
  });

  test('review requires a Delivered order with the product (403 REVIEW_NOT_ELIGIBLE)', async () => {
    const product = await createProduct();
    const a = await customerAgent();
    const res = await a.agent.post('/api/reviews').send({ productId: String(product._id), rating: 5, comment: 'Never bought it but love it' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REVIEW_NOT_ELIGIBLE');
  });
});

describe('address IDOR', () => {
  test('customer B cannot update/delete A\'s address id (404 ADDRESS_NOT_FOUND), nor use it at checkout', async () => {
    const product = await createProduct({ stock: 20, variants: [{ label: 'Cake', price: 1000 }] });
    const a = await customerAgent();
    const b = await customerAgent();
    const created = await a.agent.post('/api/auth/addresses').send(ADDRESS);
    const addrId = created.body.data.addresses[0]._id;

    const upd = await b.agent.patch(`/api/auth/addresses/${addrId}`).send({ street: 'Hacked street' });
    expect(upd.status).toBe(404);
    expect(upd.body.error.code).toBe('ADDRESS_NOT_FOUND');
    const del = await b.agent.delete(`/api/auth/addresses/${addrId}`);
    expect(del.status).toBe(404);

    const order = await placeOrder(b.agent, product, 1, { fulfillmentType: 'delivery', addressId: addrId });
    expect(order.status).toBe(404);
    expect(order.body.error.code).toBe('ADDRESS_NOT_FOUND');

    const mine = await a.agent.get('/api/auth/addresses');
    expect(mine.body.data.addresses[0].street).toBe(ADDRESS.street);
  });
});

describe('cart item IDOR', () => {
  test('customer B cannot modify A\'s cart line', async () => {
    const product = await createProduct();
    const a = await customerAgent();
    const b = await customerAgent();
    const { addToCart } = await import('./helpers/index.js');
    const cart = await addToCart(a.agent, product, 1);
    const itemId = cart.items[0]._id;
    expect((await b.agent.patch(`/api/cart/items/${itemId}`).send({ quantity: 5 })).status).toBe(404);
    expect((await b.agent.delete(`/api/cart/items/${itemId}`)).status).toBe(404);
  });
});
