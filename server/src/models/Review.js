import mongoose from 'mongoose';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const reviewSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    title: { type: String, trim: true, maxlength: 80, default: '' },
    comment: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    isVerifiedPurchase: { type: Boolean, default: true },
    isHidden: { type: Boolean, default: false },
  },
  { timestamps: true, id: false, toJSON: jsonOptions() },
);

reviewSchema.index({ product: 1, user: 1 }, { unique: true });
reviewSchema.index({ product: 1, isHidden: 1, createdAt: -1 });
reviewSchema.index({ isHidden: 1, createdAt: -1 });

/** Recompute ratingAverage (1 decimal) & ratingCount from visible reviews. */
reviewSchema.statics.recalcProductRating = async function recalcProductRating(productId) {
  const id = new mongoose.Types.ObjectId(String(productId));
  const [agg] = await this.aggregate([
    { $match: { product: id, isHidden: false } },
    { $group: { _id: '$product', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const ratingAverage = agg ? Math.round(agg.avg * 10) / 10 : 0;
  const ratingCount = agg ? agg.count : 0;
  await mongoose.model('Product').updateOne({ _id: id }, { $set: { ratingAverage, ratingCount } });
  return { ratingAverage, ratingCount };
};

export const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema);
export default Review;
