import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Review from '../models/Review.js';
import AppError from '../utils/AppError.js';
import { escapeRegex } from '../utils/helpers.js';
import { buildPagination } from '../utils/response.js';
import { serializeReview } from '../utils/serializers.js';

const notFound = () => new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found');
const SORTS = { newest: { createdAt: -1, _id: -1 }, rating_desc: { rating: -1, createdAt: -1 }, rating_asc: { rating: 1, createdAt: -1 } };

export async function listProductReviews(productId, { page, limit, sort }) {
  const pid = new mongoose.Types.ObjectId(productId);
  // Reviews of archived products are kept but no longer shown publicly (SPEC §17.6).
  const archived = await Product.exists({ _id: pid, isArchived: true });
  const filter = archived ? { _id: null } : { product: pid, isHidden: false };
  const [rows, total, dist] = await Promise.all([
    Review.find(filter).sort(SORTS[sort]).skip((page - 1) * limit).limit(limit).populate('user', 'name').lean(),
    Review.countDocuments(filter),
    Review.aggregate([{ $match: filter }, { $group: { _id: '$rating', n: { $sum: 1 } } }]),
  ]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let count = 0;
  dist.forEach((d) => {
    distribution[d._id] = d.n;
    sum += d._id * d.n;
    count += d.n;
  });
  return {
    data: rows.map((r) => serializeReview(r)),
    meta: {
      pagination: buildPagination(page, limit, total),
      summary: { ratingAverage: count ? Math.round((sum / count) * 10) / 10 : 0, ratingCount: count, distribution },
    },
  };
}

const latestDeliveredOrder = (userId, productId) =>
  Order.findOne({ user: userId, status: 'Delivered', 'items.product': productId }).sort({ deliveredAt: -1, createdAt: -1 }).select('_id').lean();

export async function eligibility(userId, productId) {
  const existing = await Review.findOne({ user: userId, product: productId }).populate('user', 'name');
  if (existing) return { canReview: false, reason: 'ALREADY_REVIEWED', review: serializeReview(existing) };
  const order = await latestDeliveredOrder(userId, productId);
  if (!order) return { canReview: false, reason: 'NOT_PURCHASED', review: null };
  return { canReview: true, reason: null, review: null };
}

export async function createReview(user, { productId, rating, title, comment }) {
  if (!(await Product.exists({ _id: productId, isArchived: { $ne: true } }))) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  if (await Review.exists({ user: user._id, product: productId })) {
    throw new AppError(409, 'REVIEW_EXISTS', 'You have already reviewed this product');
  }
  const order = await latestDeliveredOrder(user._id, productId);
  if (!order) throw new AppError(403, 'REVIEW_NOT_ELIGIBLE', 'Only customers who received this product can review it');
  let review;
  try {
    review = await Review.create({ product: productId, user: user._id, order: order._id, rating, title, comment, isVerifiedPurchase: true });
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'REVIEW_EXISTS', 'You have already reviewed this product');
    throw err;
  }
  await Review.recalcProductRating(productId);
  return serializeReview(await review.populate('user', 'name'));
}

async function findOr404(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const r = await Review.findById(id);
  if (!r) throw notFound();
  return r;
}

export async function updateReview(user, id, body) {
  const review = await findOr404(id);
  if (String(review.user) !== String(user._id)) throw new AppError(403, 'FORBIDDEN', 'You can only edit your own reviews');
  Object.entries(body).forEach(([k, v]) => { if (v !== undefined) review[k] = v; });
  await review.save();
  await Review.recalcProductRating(review.product);
  return serializeReview(await review.populate('user', 'name'));
}

export async function deleteReview(user, id) {
  const review = await findOr404(id);
  if (user.role !== 'admin' && String(review.user) !== String(user._id)) {
    throw new AppError(403, 'FORBIDDEN', 'You can only delete your own reviews');
  }
  await Review.deleteOne({ _id: review._id });
  await Review.recalcProductRating(review.product);
}

export async function setVisibility(id, isHidden) {
  const review = await findOr404(id);
  review.isHidden = isHidden;
  await review.save();
  await Review.recalcProductRating(review.product);
  await review.populate([{ path: 'user', select: 'name email' }, { path: 'product', select: 'name slug images' }]);
  return serializeReview(review, { admin: true });
}

export async function adminListReviews(q) {
  const filter = {};
  if (q.product) filter.product = q.product;
  if (q.rating) filter.rating = q.rating;
  if (q.visibility === 'visible') filter.isHidden = false;
  if (q.visibility === 'hidden') filter.isHidden = true;
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [{ comment: rx }, { title: rx }];
  }
  const [rows, total] = await Promise.all([
    Review.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate('user', 'name email')
      .populate('product', 'name slug images')
      .lean(),
    Review.countDocuments(filter),
  ]);
  return { data: rows.map((r) => serializeReview(r, { admin: true })), pagination: buildPagination(q.page, q.limit, total) };
}
