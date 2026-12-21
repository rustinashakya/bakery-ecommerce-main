// Shared test helpers. Factories create documents directly via Mongoose;
// HTTP flows go through supertest agents so the HTTP-only cookie is kept between calls.
import { afterAll, beforeAll, beforeEach } from '@jest/globals';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import app from '../../src/app.js';
import { clearDatabase, connectDB, disconnectDB } from '../../src/config/db.js';
import Category from '../../src/models/Category.js';
import Coupon from '../../src/models/Coupon.js';
import Product from '../../src/models/Product.js';
import User from '../../src/models/User.js';
import { esewaService } from '../../src/services/esewa.service.js';
import { invalidateSettingsCache } from '../../src/services/settings.service.js';
import { resetGatewayProbe, resetGatewayStatusCache } from '../../src/services/gatewayStatus.service.js';
import { addDays, todayNpt } from '../../src/utils/time.js';

export { app, request };

export const PASSWORD = 'Customer@1234';

/** Registers connect / clear / disconnect hooks for a test file. */
export function useTestDb() {
  beforeAll(async () => {
    await connectDB();
  });
  beforeEach(async () => {
    await clearDatabase();
    // settings / gateway caches are process-wide; reset them so tests never leak into each other
    invalidateSettingsCache();
    resetGatewayProbe();
    resetGatewayStatusCache();
  });
  afterAll(async () => {
    await disconnectDB();
  });
}

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq += 1)}`;

// bcryptjs at cost 12 takes ~1.3 s per hash on this machine. Factory users are inserted with a
// pre-computed low-cost hash (bypassing the pre-save hook) to keep the suite fast. The real
// hashing path (cost >= 10) is covered via POST /auth/register in auth.test.js.
const hashCache = new Map();
const fastHash = async (pw) => {
  if (!hashCache.has(pw)) hashCache.set(pw, await bcrypt.hash(pw, 4));
  return hashCache.get(pw);
};

export async function createUser(overrides = {}) {
  const n = uniq();
  const now = new Date();
  const doc = {
    name: overrides.name || `Test User ${n}`,
    email: (overrides.email || `user${n}@example.com`).toLowerCase(),
    password: await fastHash(overrides.password || PASSWORD),
    role: overrides.role || 'customer',
    isEmailVerified: overrides.isEmailVerified ?? true, // ordering needs a confirmed email
    addresses: [],
    wishlist: [],
    createdAt: now,
    updatedAt: now,
    ...(overrides.phone ? { phone: overrides.phone } : {}),
  };
  const { insertedId } = await User.collection.insertOne(doc);
  return User.findById(insertedId);
}

/** Returns a supertest agent logged in as `user` (cookie stored in the agent). */
export async function loginAgent(user, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: user.email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export async function customerAgent(overrides = {}) {
  const user = await createUser(overrides);
  return { user, agent: await loginAgent(user) };
}

export async function adminAgent() {
  const user = await createUser({ role: 'admin' });
  return { user, agent: await loginAgent(user) };
}

export async function createCategory(overrides = {}) {
  const n = uniq();
  return Category.create({ name: overrides.name || `Category ${n}`, isActive: true, ...overrides });
}

export async function createProduct(overrides = {}) {
  const n = uniq();
  const category = overrides.category || (await createCategory())._id;
  return Product.create({
    name: `Product ${n}`,
    slug: `product-${n}`,
    description: 'A lovely test bake for QA.',
    category,
    variants: [
      { label: 'Single', price: 150 },
      { label: 'Box of 6', price: 800 },
    ],
    stock: 10,
    leadTimeHours: 0,
    isActive: true,
    images: [{ url: 'https://example.com/a.jpg', publicId: '' }],
    ...overrides,
  });
}

export async function createCoupon(overrides = {}) {
  return Coupon.create({
    code: 'WELCOME10',
    type: 'percentage',
    value: 10,
    minOrderValue: 0,
    startsAt: new Date(Date.now() - 24 * 3600 * 1000),
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    maxUses: null,
    isActive: true,
    ...overrides,
  });
}

export const line = (product, quantity = 1, variantIndex = 0, extra = {}) => ({
  productId: String(product._id),
  variantId: String(product.variants[variantIndex]._id),
  quantity,
  ...extra,
});

export async function addToCart(agent, product, quantity = 1, variantIndex = 0, extra = {}) {
  const res = await agent.post('/api/cart/items').send(line(product, quantity, variantIndex, extra));
  if (res.status !== 200) throw new Error(`addToCart failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.cart;
}

/** A date safely inside the lead-time + 14 day window (Kathmandu). */
export const futureDate = (days = 3) => addDays(todayNpt(), days);

export const ADDRESS = {
  label: 'Home',
  fullName: 'Sita Sharma',
  phone: '9841234567',
  street: 'House 12, Ganesh Marg',
  area: 'Baneshwor',
  city: 'Kathmandu',
  landmark: '',
};

export function orderBody(overrides = {}) {
  const type = overrides.fulfillmentType || 'pickup';
  return {
    fulfillmentType: type,
    scheduledDate: futureDate(3),
    timeSlot: type === 'pickup' ? '10:00-12:00' : '16:00-18:00',
    paymentMethod: 'COD',
    ...(type === 'delivery' && !overrides.addressId ? { address: ADDRESS } : {}),
    ...overrides,
  };
}

/** Fill cart with product×qty and place an order. Returns the response. */
export async function placeOrder(agent, product, quantity = 1, overrides = {}) {
  await addToCart(agent, product, quantity);
  return agent.post('/api/orders').send(orderBody(overrides));
}

/** Build the base64 `data` payload eSewa appends to success_url, signed with the server key. */
export function esewaCallback({
  transaction_uuid,
  total_amount,
  status = 'COMPLETE',
  product_code = 'EPAYTEST',
  transaction_code = '000AWEO',
  signed_field_names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names',
  signature,
  tamper,
} = {}) {
  const payload = { transaction_code, status, total_amount: String(total_amount), transaction_uuid, product_code, signed_field_names };
  const message = signed_field_names
    .split(',')
    .map((f) => `${f}=${payload[f]}`)
    .join(',');
  payload.signature = signature ?? esewaService.sign(message);
  if (tamper) Object.assign(payload, tamper); // modify AFTER signing
  return Buffer.from(JSON.stringify(payload)).toString('base64');
}

export const flush = () => new Promise((r) => { setTimeout(r, 20); });
