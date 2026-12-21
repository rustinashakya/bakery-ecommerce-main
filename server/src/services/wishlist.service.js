import { MAX_WISHLIST } from '../config/business.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { serializeProductCard } from '../utils/serializers.js';

export async function getWishlist(user) {
  const ids = (user.wishlist || []).map(String);
  const products = await Product.find({ _id: { $in: ids } }).populate('category', 'name slug isActive').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) await User.updateOne({ _id: user._id }, { $pull: { wishlist: { $in: missing } } });
  return [...ids]
    .reverse()
    .filter((id) => byId.has(id))
    .map((id) => {
      const p = byId.get(id);
      return { ...serializeProductCard(p), isActive: !!p.isActive && !p.isArchived && p.category?.isActive !== false };
    });
}

export async function addToWishlist(user, productId) {
  if (!(await Product.exists({ _id: productId, isActive: true, isArchived: { $ne: true } }))) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const already = (user.wishlist || []).some((id) => String(id) === String(productId));
  if (!already) {
    const res = await User.findOneAndUpdate(
      { _id: user._id, $expr: { $lt: [{ $size: { $ifNull: ['$wishlist', []] } }, MAX_WISHLIST] } },
      { $addToSet: { wishlist: productId } },
      { returnDocument: 'after' },
    );
    if (!res) throw new AppError(400, 'WISHLIST_LIMIT', `Your wishlist can hold at most ${MAX_WISHLIST} items`);
    return res.wishlist.map(String);
  }
  return user.wishlist.map(String);
}

export async function removeFromWishlist(user, productId) {
  const res = await User.findOneAndUpdate({ _id: user._id }, { $pull: { wishlist: productId } }, { returnDocument: 'after' });
  return res.wishlist.map(String);
}
