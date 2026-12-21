import mongoose from 'mongoose';
import { AUTO_EXPIRE_REASON, ORDER_STATUSES } from '../config/business.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { escapeRegex } from '../utils/helpers.js';
import { buildPagination } from '../utils/response.js';
import { serializeOrderSummary, serializeUser } from '../utils/serializers.js';
import { addDays, nptDayStart, todayNpt } from '../utils/time.js';
import { orderSearchRegex } from './order.service.js';
import { getSettings } from './settings.service.js';

const NOT_AUTO_EXPIRED = { cancelReason: { $ne: AUTO_EXPIRE_REASON } };

/** GET /admin/stats — SPEC US-D1. */
export async function getStats(range = '7d', now = new Date()) {
  const days = range === '30d' ? 30 : 7;
  const today = todayNpt(now);
  const firstDay = addDays(today, -(days - 1));
  const rangeStart = nptDayStart(firstDay);
  const { lowStockThreshold } = await getSettings();

  const [revenueAll, revenueRange, totalOrders, rangeOrders, lowStockCount, pendingOrders, series, statusRows, paymentRows, topProducts, lowStock, recent] =
    await Promise.all([
      Order.aggregate([{ $match: { paymentStatus: 'Paid' } }, { $group: { _id: null, sum: { $sum: '$pricing.total' }, n: { $sum: 1 } } }]),
      Order.aggregate([
        { $match: { paymentStatus: 'Paid', paidAt: { $gte: rangeStart } } },
        { $group: { _id: null, sum: { $sum: '$pricing.total' } } },
      ]),
      Order.countDocuments(NOT_AUTO_EXPIRED),
      Order.countDocuments({ ...NOT_AUTO_EXPIRED, createdAt: { $gte: rangeStart } }),
      Product.countDocuments({ isActive: true, isArchived: { $ne: true }, stock: { $lte: lowStockThreshold } }),
      Order.countDocuments({ status: 'Pending' }),
      Order.aggregate([
        { $match: { paymentStatus: 'Paid', paidAt: { $gte: rangeStart } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: '+05:45' } },
            revenue: { $sum: '$pricing.total' },
            orders: { $sum: 1 },
          },
        },
      ]),
      Order.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      Order.aggregate([{ $match: NOT_AUTO_EXPIRED }, { $group: { _id: '$paymentMethod', n: { $sum: 1 } } }]),
      Product.find({}).sort({ soldCount: -1, _id: -1 }).limit(5).select('name slug images soldCount').lean(),
      Product.find({ isActive: true, isArchived: { $ne: true }, stock: { $lte: lowStockThreshold } }).sort({ stock: 1, _id: 1 }).limit(10).select('name slug stock images').lean(),
      Order.find({}).sort({ createdAt: -1, _id: -1 }).limit(8).lean(),
    ]);

  const totalRevenue = revenueAll[0]?.sum || 0;
  const paidOrders = revenueAll[0]?.n || 0;
  const seriesMap = new Map(series.map((s) => [s._id, s]));
  const revenueSeries = Array.from({ length: days }, (_, i) => {
    const date = addDays(firstDay, i);
    const s = seriesMap.get(date);
    return { date, revenue: s?.revenue || 0, orders: s?.orders || 0 };
  });
  const statusBreakdown = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  statusRows.forEach((r) => { if (r._id in statusBreakdown) statusBreakdown[r._id] = r.n; });
  const paymentBreakdown = { eSewa: 0, Khalti: 0, Stripe: 0, COD: 0 };
  paymentRows.forEach((r) => { if (r._id in paymentBreakdown) paymentBreakdown[r._id] = r.n; });

  return {
    range,
    kpis: {
      totalRevenue,
      rangeRevenue: revenueRange[0]?.sum || 0,
      totalOrders,
      rangeOrders,
      paidOrders,
      averageOrderValue: paidOrders ? Math.round(totalRevenue / paidOrders) : 0,
      lowStockCount,
      pendingOrders,
    },
    revenueSeries,
    statusBreakdown,
    paymentBreakdown,
    topProducts: topProducts.map((p) => ({ _id: String(p._id), name: p.name, slug: p.slug, primaryImage: p.images?.[0]?.url ?? null, soldCount: p.soldCount })),
    lowStock: lowStock.map((p) => ({ _id: String(p._id), name: p.name, slug: p.slug, stock: p.stock, primaryImage: p.images?.[0]?.url ?? null })),
    recentOrders: recent.map((o) => serializeOrderSummary(o, { withCustomer: true })),
  };
}

const ORDER_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  scheduled: { 'fulfillment.scheduledDate': 1, 'fulfillment.timeSlot': 1, _id: 1 },
  total_desc: { 'pricing.total': -1, _id: -1 },
};

/** GET /admin/orders — §13.4. */
export async function listOrders(q) {
  const base = {};
  if (q.paymentMethod) base.paymentMethod = q.paymentMethod;
  if (q.paymentStatus) base.paymentStatus = q.paymentStatus;
  if (q.fulfillmentType) base['fulfillment.type'] = q.fulfillmentType;
  if (q.hasInscription) base.hasInscription = true;
  if (q.dateFrom || q.dateTo) {
    if (q.dateField === 'createdAt') {
      base.createdAt = {};
      if (q.dateFrom) base.createdAt.$gte = nptDayStart(q.dateFrom);
      if (q.dateTo) base.createdAt.$lt = nptDayStart(addDays(q.dateTo, 1));
    } else {
      base['fulfillment.scheduledDate'] = {};
      if (q.dateFrom) base['fulfillment.scheduledDate'].$gte = q.dateFrom;
      if (q.dateTo) base['fulfillment.scheduledDate'].$lte = q.dateTo;
    }
  }
  if (q.search) Object.assign(base, orderSearchRegex(q.search));
  const filter = { ...base, ...(q.status ? { status: q.status } : {}) };

  const [rows, total, counts] = await Promise.all([
    Order.find(filter).sort(ORDER_SORTS[q.sort]).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Order.countDocuments(filter),
    Order.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const statusCounts = { all: 0, ...Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) };
  counts.forEach((c) => {
    statusCounts[c._id] = c.n;
    statusCounts.all += c.n;
  });
  return {
    data: rows.map((o) => serializeOrderSummary(o, { withCustomer: true, withInscriptions: true })),
    meta: { pagination: buildPagination(q.page, q.limit, total), statusCounts },
  };
}

const customerStatsLookup = {
  $lookup: {
    from: 'orders',
    let: { uid: '$_id' },
    pipeline: [
      { $match: { $expr: { $eq: ['$user', '$$uid'] }, cancelReason: { $ne: AUTO_EXPIRE_REASON } } },
      { $project: { createdAt: 1, paymentStatus: 1, total: '$pricing.total' } },
    ],
    as: 'orders',
  },
};
const customerStatsFields = {
  $addFields: {
    orderCount: { $size: '$orders' },
    totalSpent: {
      $sum: { $map: { input: '$orders', as: 'o', in: { $cond: [{ $eq: ['$$o.paymentStatus', 'Paid'] }, '$$o.total', 0] } } },
    },
    lastOrderAt: { $max: '$orders.createdAt' },
  },
};

/** GET /admin/customers — §13.8. */
export async function listCustomers(q) {
  const match = { role: 'customer' };
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    match.$or = [{ name: rx }, { email: rx }];
  }
  const sort = {
    newest: { createdAt: -1, _id: -1 },
    total_spent: { totalSpent: -1, _id: -1 },
    order_count: { orderCount: -1, _id: -1 },
  }[q.sort];
  const [result] = await User.aggregate([
    { $match: match },
    customerStatsLookup,
    customerStatsFields,
    { $sort: sort },
    {
      $facet: {
        rows: [
          { $skip: (q.page - 1) * q.limit },
          { $limit: q.limit },
          { $project: { name: 1, email: 1, phone: 1, createdAt: 1, orderCount: 1, totalSpent: 1, lastOrderAt: 1 } },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const total = result.total[0]?.n || 0;
  return {
    data: result.rows.map((r) => ({
      _id: String(r._id),
      name: r.name,
      email: r.email,
      phone: r.phone ?? null,
      createdAt: r.createdAt,
      orderCount: r.orderCount,
      totalSpent: r.totalSpent,
      lastOrderAt: r.lastOrderAt ?? null,
    })),
    pagination: buildPagination(q.page, q.limit, total),
  };
}

/** GET /admin/customers/:id — §13.9. */
export async function getCustomer(id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, 'USER_NOT_FOUND', 'Customer not found');
  const user = await User.findById(id).lean();
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Customer not found');
  const [[stats], recent] = await Promise.all([
    User.aggregate([{ $match: { _id: user._id } }, customerStatsLookup, customerStatsFields, { $project: { orderCount: 1, totalSpent: 1 } }]),
    Order.find({ user: user._id }).sort({ createdAt: -1, _id: -1 }).limit(10).lean(),
  ]);
  return {
    customer: { ...serializeUser(user, { includeWishlist: false }), orderCount: stats?.orderCount || 0, totalSpent: stats?.totalSpent || 0 },
    recentOrders: recent.map((o) => serializeOrderSummary(o)),
  };
}
