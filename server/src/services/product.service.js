import mongoose from 'mongoose';
import { CLOUDINARY_FOLDER, MAX_PRODUCT_IMAGES } from '../config/business.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { escapeRegex, isObjectId, slugify } from '../utils/helpers.js';
import { buildPagination } from '../utils/response.js';
import { serializeProduct, serializeProductCard } from '../utils/serializers.js';
import { getSettings } from './settings.service.js';
import { uploadService } from './upload.service.js';

// Archived products (SPEC §17.6) are invisible to every public read.
const NOT_ARCHIVED = { isArchived: { $ne: true } };

const notFound = () => new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
const CATEGORY_FIELDS = 'name slug isActive';

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { minPrice: 1, _id: -1 },
  price_desc: { minPrice: -1, _id: -1 },
  top_rated: { ratingAverage: -1, ratingCount: -1, _id: -1 },
  best_selling: { soldCount: -1, _id: -1 },
};

const activeCategoryIds = async () => (await Category.find({ isActive: true }).select('_id').lean()).map((c) => c._id);

/** GET /products — public catalog (§5.1). */
export async function listProducts(q) {
  const activeIds = await activeCategoryIds();
  const filter = { isActive: true, ...NOT_ARCHIVED, category: { $in: activeIds } };
  if (q.category?.length) {
    const cats = await Category.find({ slug: { $in: q.category }, isActive: true }).select('_id').lean();
    filter.category = { $in: cats.map((c) => c._id) };
  }
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [{ name: rx }, { tags: rx }];
  }
  if (q.dietary?.length) filter.dietaryTags = { $all: q.dietary };
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.minPrice = {};
    if (q.minPrice !== undefined) filter.minPrice.$gte = q.minPrice;
    if (q.maxPrice !== undefined) filter.minPrice.$lte = q.maxPrice;
  }
  if (q.minRating !== undefined) filter.ratingAverage = { $gte: q.minRating };
  if (q.featured) filter.isFeatured = true;
  if (q.seasonal) filter.isSeasonal = true;
  if (q.inStock) filter.stock = { $gt: 0 };

  const [rows, total, range] = await Promise.all([
    Product.find(filter)
      .sort(SORTS[q.sort] || SORTS.newest)
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate('category', CATEGORY_FIELDS)
      .lean(),
    Product.countDocuments(filter),
    Product.aggregate([
      { $match: { isActive: true, ...NOT_ARCHIVED, category: { $in: activeIds } } },
      { $group: { _id: null, min: { $min: '$minPrice' }, max: { $max: '$minPrice' } } },
    ]),
  ]);
  return {
    data: rows.map(serializeProductCard),
    meta: {
      pagination: buildPagination(q.page, q.limit, total),
      priceRange: { min: range[0]?.min ?? 0, max: range[0]?.max ?? 0 },
    },
  };
}

/** GET /products/:idOrSlug (§5.2). Admins also see inactive products. */
export async function getProduct(idOrSlug, { admin = false } = {}) {
  const query = isObjectId(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug.toLowerCase() };
  const product = await Product.findOne(query).populate('category', CATEGORY_FIELDS).lean();
  // Archived → 404 for everyone, admins included (they use /admin/products?status=archived).
  if (!product || product.isArchived) throw notFound();
  if (!admin && (!product.isActive || product.category?.isActive === false)) throw notFound();
  const related = await Product.find({ category: product.category?._id, isActive: true, ...NOT_ARCHIVED, _id: { $ne: product._id } })
    .sort({ soldCount: -1, _id: -1 })
    .limit(4)
    .populate('category', CATEGORY_FIELDS)
    .lean();
  return { product: serializeProduct(product), related: related.map(serializeProductCard) };
}

async function uniqueSlug(name, excludeId) {
  const base = slugify(name);
  let slug = base;
  for (let i = 2; i < 1000; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const clash = await Product.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
    if (!clash) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${Date.now()}`;
}

async function assertCategory(id) {
  if (!(await Category.exists({ _id: id }))) {
    throw new AppError(400, 'CATEGORY_NOT_FOUND', 'Category not found', [{ field: 'category', message: 'Category not found' }]);
  }
}

const loadDetail = async (id) => serializeProduct(await Product.findById(id).populate('category', CATEGORY_FIELDS).lean());

async function findOr404(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const p = await Product.findById(id);
  if (!p) throw notFound();
  return p;
}

export async function createProduct(body) {
  await assertCategory(body.category);
  const slug = await uniqueSlug(body.name);
  const variants = body.variants.map(({ _id, weightGrams, ...v }) => ({ ...v, ...(weightGrams ? { weightGrams } : {}) }));
  // settings.defaultLeadTimeHours is only the default for new products (SPEC §17.1)
  const leadTimeHours = body.leadTimeHours ?? (await getSettings()).defaultLeadTimeHours;
  const product = await Product.create({ ...body, leadTimeHours, variants, slug, images: [], isArchived: false, archivedAt: null });
  return loadDetail(product._id);
}

export async function updateProduct(id, body) {
  const product = await findOr404(id);
  if (body.category) await assertCategory(body.category);
  const { variants, ...rest } = body;
  Object.entries(rest).forEach(([k, v]) => { if (v !== undefined) product[k] = v; });
  if (variants) {
    product.variants = variants.map(({ _id, weightGrams, ...v }) => ({
      ...v,
      ...(weightGrams ? { weightGrams } : {}),
      ...(_id ? { _id: new mongoose.Types.ObjectId(_id) } : {}),
    }));
  }
  if (body.name !== undefined && product.isModified('name')) product.slug = await uniqueSlug(body.name, product._id);
  await product.save();
  return loadDetail(product._id);
}

/**
 * DELETE /products/:id — §5.5 (v1.2). Products referenced by any order are soft-archived (images and
 * reviews kept: invoices and order snapshots reference the image URLs); otherwise hard-deleted.
 * Returns { archived, product }.
 */
export async function deleteProduct(id, now = new Date()) {
  const product = await findOr404(id);
  if (await Order.exists({ 'items.product': product._id })) {
    const $set = product.isArchived
      ? { isActive: false, isFeatured: false } // idempotent: keep the original archivedAt
      : { isArchived: true, archivedAt: now, isActive: false, isFeatured: false };
    const archived = await Product.findOneAndUpdate({ _id: product._id }, { $set }, { returnDocument: 'after' });
    await User.updateMany({ wishlist: product._id }, { $pull: { wishlist: product._id } });
    return { archived: true, product: { _id: String(archived._id), isArchived: true, isActive: false, archivedAt: archived.archivedAt } };
  }
  await Product.deleteOne({ _id: product._id });
  await Promise.all([
    uploadService.destroyMany(product.images.map((i) => i.publicId)),
    Review.deleteMany({ product: product._id }),
    User.updateMany({ wishlist: product._id }, { $pull: { wishlist: product._id } }),
  ]);
  return { archived: false, product: null };
}

/** PATCH /products/:id/restore — §5.11. Unarchives but leaves the product inactive. */
export async function restoreProduct(id) {
  const product = await findOr404(id);
  const restored = await Product.findOneAndUpdate(
    { _id: product._id, isArchived: true },
    { $set: { isArchived: false, archivedAt: null, isActive: false } },
    { returnDocument: 'after' },
  );
  if (!restored) throw new AppError(409, 'PRODUCT_NOT_ARCHIVED', 'This product is not archived');
  return loadDetail(restored._id);
}

export async function addImages(id, files, alt = '') {
  const product = await findOr404(id);
  if (!files?.length) throw new AppError(400, 'NO_FILES', 'Please choose at least one image');
  if (product.images.length + files.length > MAX_PRODUCT_IMAGES) {
    throw new AppError(400, 'IMAGE_LIMIT', `A product can have at most ${MAX_PRODUCT_IMAGES} images`);
  }
  const uploaded = await uploadService.uploadMany(files, CLOUDINARY_FOLDER);
  try {
    const updated = await Product.findOneAndUpdate(
      { _id: product._id, $expr: { $lte: [{ $add: [{ $size: '$images' }, uploaded.length] }, MAX_PRODUCT_IMAGES] } },
      { $push: { images: { $each: uploaded.map((u) => ({ url: u.url, publicId: u.publicId, alt: alt || product.name })) } } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new AppError(400, 'IMAGE_LIMIT', `A product can have at most ${MAX_PRODUCT_IMAGES} images`);
  } catch (err) {
    await uploadService.destroyMany(uploaded.map((u) => u.publicId));
    throw err;
  }
  return { product: await loadDetail(product._id), count: uploaded.length };
}

export async function removeImage(id, imageId) {
  const product = await findOr404(id);
  const img = product.images.id(imageId);
  if (!img) throw new AppError(404, 'IMAGE_NOT_FOUND', 'Image not found');
  const { publicId } = img;
  await Product.updateOne({ _id: product._id }, { $pull: { images: { _id: img._id } } });
  if (publicId) await uploadService.destroy(publicId);
  return loadDetail(product._id);
}

export async function reorderImages(id, imageIds) {
  const product = await findOr404(id);
  const current = product.images.map((i) => String(i._id));
  const valid = imageIds.length === current.length && new Set(imageIds).size === imageIds.length && imageIds.every((x) => current.includes(x));
  if (!valid) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', [
      { field: 'imageIds', message: 'imageIds must be a permutation of the current image ids' },
    ]);
  }
  product.images = imageIds.map((x) => product.images.id(x).toObject());
  await product.save();
  return loadDetail(product._id);
}

export async function setStock(id, stock) {
  const p = await Product.findOneAndUpdate({ _id: (await findOr404(id))._id }, { $set: { stock } }, { returnDocument: 'after', runValidators: true });
  return { _id: String(p._id), stock: p.stock, isLowStock: p.stock <= (await getSettings()).lowStockThreshold };
}

export async function setToggles(id, toggles) {
  const $set = Object.fromEntries(Object.entries(toggles).filter(([, v]) => v !== undefined));
  const p = await Product.findOneAndUpdate({ _id: (await findOr404(id))._id }, { $set }, { returnDocument: 'after' });
  return { _id: String(p._id), isActive: p.isActive, isFeatured: p.isFeatured, isSeasonal: p.isSeasonal };
}

const ADMIN_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  name: { name: 1, _id: 1 },
  stock_asc: { stock: 1, _id: 1 },
  best_selling: { soldCount: -1, _id: -1 },
  price_asc: { minPrice: 1, _id: 1 },
};

/** GET /admin/products (§13.2). */
export async function adminListProducts(q) {
  const filter = {};
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [{ name: rx }, { tags: rx }, { slug: rx }];
  }
  if (q.category) {
    const cat = await Category.findOne(isObjectId(q.category) ? { _id: q.category } : { slug: q.category.toLowerCase() }).select('_id').lean();
    filter.category = cat ? cat._id : null;
  }
  // v1.2: all/active/inactive exclude archived products; status=archived lists only them.
  if (q.status === 'archived') filter.isArchived = true;
  else Object.assign(filter, NOT_ARCHIVED);
  if (q.status === 'active') filter.isActive = true;
  if (q.status === 'inactive') filter.isActive = false;
  if (q.lowStock) {
    filter.stock = { $lte: (await getSettings()).lowStockThreshold };
    Object.assign(filter, NOT_ARCHIVED);
    if (q.status === 'archived') filter.isArchived = { $in: [] }; // low-stock never includes archived
  }
  if (q.featured) filter.isFeatured = true;
  const [rows, total] = await Promise.all([
    Product.find(filter).sort(ADMIN_SORTS[q.sort]).skip((q.page - 1) * q.limit).limit(q.limit).populate('category', CATEGORY_FIELDS).lean(),
    Product.countDocuments(filter),
  ]);
  return { data: rows.map(serializeProduct), pagination: buildPagination(q.page, q.limit, total) };
}
