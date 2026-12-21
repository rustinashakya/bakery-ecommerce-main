/* eslint-disable no-console */
/**
 * Seed script — SPEC §15.
 *   npm run seed          wipe + insert sample data (idempotent: re-running gives the same dataset)
 *   npm run seed:destroy  wipe only
 * seedIfEmpty() (server start with SEED_IF_EMPTY=true) inserts the same data into an empty DB; it never wipes.
 * Uses MONGODB_URI (or MONGODB_URI_TEST when NODE_ENV=test).
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import env from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cart, Category, Coupon, Order, Product, Review, StoreSettings, User } from '../src/models/index.js';
import { getSettings, invalidateSettingsCache } from '../src/services/settings.service.js';
import { computePricing } from '../src/services/pricing.service.js';
import { generateOrderNumber } from '../src/services/order.service.js';
import { addDays, toNptDate } from '../src/utils/time.js';
import { slugify } from '../src/utils/helpers.js';
import * as data from './data.js';

/** Checked before anything is written; the messages never contain the value (mongoose's would). */
function assertAdminPassword() {
  const pw = env.SEED_ADMIN_PASSWORD;
  // 8 = User model minimum; bcrypt ignores everything after 72 bytes
  if (pw && (pw.length < 8 || Buffer.byteLength(pw) > 72)) {
    throw new Error('SEED_ADMIN_PASSWORD must be 8 to 72 characters long');
  }
}

async function wipe() {
  await Promise.all([User, Category, Product, Cart, Order, Coupon, Review, StoreSettings].map((m) => m.deleteMany({})));
}

async function seed() {
  const now = new Date();

  // StoreSettings singleton (SPEC §17.2): creates the defaults, or keeps the document if one already exists
  invalidateSettingsCache();
  const settings = await getSettings();

  const users = {};
  for (const u of data.users) {
    // create() → pre('save') hook hashes the password
    // eslint-disable-next-line no-await-in-loop
    users[u.email] = await User.create(u.role === 'admin' && env.SEED_ADMIN_PASSWORD ? { ...u, password: env.SEED_ADMIN_PASSWORD } : u);
  }

  const categories = {};
  for (const c of data.categories) {
    // eslint-disable-next-line no-await-in-loop
    const doc = await Category.create({ ...c, image: { url: c.image.url, publicId: '' }, isActive: true });
    categories[doc.slug] = doc;
  }

  const products = {};
  for (const [i, p] of data.products.entries()) {
    // eslint-disable-next-line no-await-in-loop
    const doc = await Product.create({
      ...p,
      slug: slugify(p.name),
      category: categories[p.category]._id,
      isActive: true,
      // stagger createdAt so "newest" sort is deterministic
      createdAt: new Date(now.getTime() - (data.products.length - i) * 60 * 60 * 1000),
    });
    products[p.name] = doc;
  }

  const existingCodes = await Coupon.distinct('code');
  const coupons = await Coupon.insertMany(data.coupons(now).filter((c) => !existingCodes.includes(c.code)));

  let orderCount = 0;
  let reviewCount = 0;
  for (const o of data.demoOrders) {
    const user = users[o.customer];
    const placed = new Date(now.getTime() - o.daysAgo * 24 * 60 * 60 * 1000);
    const items = o.items.map((it) => {
      const prod = products[it.product];
      const variant = prod.variants.find((v) => v.label === it.variant);
      return {
        product: prod._id,
        name: prod.name,
        slug: prod.slug,
        image: prod.images[0]?.url || '',
        variantId: variant._id,
        variantLabel: variant.label,
        flavor: it.flavor || '',
        sponge: it.sponge || '',
        frosting: it.frosting || '',
        inscription: it.inscription || '',
        unitPrice: variant.price,
        quantity: it.quantity,
        lineTotal: variant.price * it.quantity,
        leadTimeHours: prod.leadTimeHours,
        dietaryTags: [...(prod.dietaryTags || [])],
        allergens: [...(prod.allergens || [])],
      };
    });
    const pricing = computePricing({ lines: items, coupon: null, fulfillmentType: 'delivery', settings });
    const addr = user.addresses[0];
    const scheduledDate = addDays(toNptDate(placed), 2);
    const at = (h) => new Date(placed.getTime() + h * 60 * 60 * 1000);
    // eslint-disable-next-line no-await-in-loop
    const order = await Order.create({
      orderNumber: generateOrderNumber(placed),
      user: user._id,
      customer: { name: user.name, email: user.email, phone: user.phone },
      items,
      fulfillment: {
        type: 'delivery',
        scheduledDate,
        timeSlot: '16:00-18:00',
        address: { label: addr.label, fullName: addr.fullName, phone: addr.phone, street: addr.street, area: addr.area, city: addr.city, landmark: addr.landmark },
      },
      pricing: { subtotal: pricing.subtotal, couponCode: null, discount: 0, taxableAmount: pricing.taxableAmount, taxRate: pricing.taxRate, pricesIncludeTax: pricing.pricesIncludeTax, tax: pricing.tax, deliveryFee: pricing.deliveryFee, total: pricing.total },
      paymentMethod: 'COD',
      paymentStatus: 'Paid',
      isPaid: true,
      paidAt: at(50),
      status: 'Delivered',
      statusHistory: [
        { status: 'Pending', at: placed, by: user._id, byRole: 'customer', note: 'Order placed' },
        { status: 'Confirmed', at: at(1), by: users['admin@bakery.com']._id, byRole: 'admin', note: '' },
        { status: 'Baking', at: at(30), by: users['admin@bakery.com']._id, byRole: 'admin', note: '' },
        { status: 'Out for Delivery', at: at(48), by: users['admin@bakery.com']._id, byRole: 'admin', note: '' },
        { status: 'Delivered', at: at(50), by: users['admin@bakery.com']._id, byRole: 'admin', note: '' },
        { status: 'Delivered', at: at(50), by: users['admin@bakery.com']._id, byRole: 'admin', note: 'COD payment received' },
      ],
      stockDecremented: true,
      deliveredAt: at(50),
      createdAt: placed,
    });
    orderCount += 1;
    for (const r of o.reviews) {
      // eslint-disable-next-line no-await-in-loop
      await Review.create({ product: products[r.product]._id, user: user._id, order: order._id, rating: r.rating, title: r.title, comment: r.comment, createdAt: at(60) });
      reviewCount += 1;
    }
  }
  for (const p of Object.values(products)) {
    // eslint-disable-next-line no-await-in-loop
    await Review.recalcProductRating(p._id);
  }

  return { settings: 1, users: Object.keys(users).length, categories: Object.keys(categories).length, products: Object.keys(products).length, coupons: coupons.length, orders: orderCount, reviews: reviewCount };
}

/**
 * First-run seeding: inserts the sample data only when users, categories, products and orders are all empty.
 * Returns true if it seeded. Never deletes anything. Needs an open DB connection.
 */
export async function seedIfEmpty() {
  const found = await Promise.all([User, Category, Product, Order].map((m) => m.exists({})));
  if (found.some(Boolean)) return false;
  if (env.isProduction && !env.SEED_ADMIN_PASSWORD) {
    throw new Error('SEED_IF_EMPTY needs SEED_ADMIN_PASSWORD in production (the default admin password is public)');
  }
  assertAdminPassword();
  const counts = await seed();
  if (!env.isTest) console.log('[seed] empty database, inserted sample data:', counts);
  return true;
}

async function main() {
  const destroyOnly = process.argv.includes('--destroy');
  if (!destroyOnly) assertAdminPassword();
  const dbName = new URL(env.MONGODB_URI).pathname.slice(1);
  await connectDB();
  console.log(`[seed] connected to "${dbName}"`);
  await wipe();
  console.log('[seed] wiped users, categories, products, carts, orders, coupons, reviews, store settings');
  if (destroyOnly) {
    console.log('[seed] destroy complete');
    return;
  }
  const counts = await seed();
  console.log('[seed] inserted:', counts);
  console.log('[seed] login credentials (sample data only):');
  data.users.forEach((u) => {
    const password = u.role === 'admin' && env.SEED_ADMIN_PASSWORD ? '(value of SEED_ADMIN_PASSWORD)' : u.password;
    console.log(`         ${u.role.padEnd(8)} ${u.email} / ${password}`);
  });
  console.log('[seed] coupons: WELCOME10 (10%, max Rs. 500), SWEET200 (Rs. 200 off ≥ Rs. 1,500), EXPIRED50 (expired)');
}

// Run only as a script (npm run seed), never on import.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main()
    .then(() => disconnectDB())
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('[seed] failed:', err);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    });
}
