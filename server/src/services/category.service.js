import mongoose from 'mongoose';
import { CLOUDINARY_CATEGORY_FOLDER } from '../config/business.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import { escapeRegex, isObjectId, slugify } from '../utils/helpers.js';
import { serializeCategory } from '../utils/serializers.js';
import { uploadService } from './upload.service.js';

const notFound = () => new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');

async function productCounts(activeOnly) {
  const rows = await Product.aggregate([
    { $match: activeOnly ? { isActive: true } : {} },
    { $group: { _id: '$category', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

export async function listCategories({ admin = false } = {}) {
  const [cats, counts] = await Promise.all([
    Category.find(admin ? {} : { isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    productCounts(!admin),
  ]);
  return cats.map((c) => serializeCategory(c, counts.get(String(c._id)) || 0));
}

export async function getCategory(idOrSlug, { admin = false } = {}) {
  const cat = await Category.findOne(isObjectId(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug.toLowerCase() }).lean();
  if (!cat || (!admin && !cat.isActive)) throw notFound();
  const count = await Product.countDocuments({ category: cat._id, ...(admin ? {} : { isActive: true }) });
  return serializeCategory(cat, count);
}

async function assertUniqueName(name, excludeId) {
  const clash = await Category.exists({
    $or: [{ name: new RegExp(`^${escapeRegex(name)}$`, 'i') }, { slug: slugify(name) }],
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });
  if (clash) throw new AppError(409, 'CATEGORY_EXISTS', 'A category with that name already exists', [{ field: 'name', message: 'Already exists' }]);
}

const wrapDup = async (fn) => {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'CATEGORY_EXISTS', 'A category with that name already exists', [{ field: 'name', message: 'Already exists' }]);
    throw err;
  }
};

async function findOr404(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const c = await Category.findById(id);
  if (!c) throw notFound();
  return c;
}

const withCount = async (cat) => serializeCategory(cat, await Product.countDocuments({ category: cat._id }));

export async function createCategory(body) {
  await assertUniqueName(body.name);
  const cat = await wrapDup(() => Category.create(body));
  return withCount(cat);
}

export async function updateCategory(id, body) {
  const cat = await findOr404(id);
  if (body.name !== undefined) await assertUniqueName(body.name, cat._id);
  Object.entries(body).forEach(([k, v]) => { if (v !== undefined) cat[k] = v; });
  await wrapDup(() => cat.save());
  return withCount(cat);
}

export async function setCategoryImage(id, file) {
  const cat = await findOr404(id);
  if (!file) throw new AppError(400, 'NO_FILES', 'Please choose an image');
  const uploaded = await uploadService.uploadBuffer(file.buffer, CLOUDINARY_CATEGORY_FOLDER);
  const oldPublicId = cat.image?.publicId;
  try {
    cat.image = { url: uploaded.url, publicId: uploaded.publicId };
    await cat.save();
  } catch (err) {
    await uploadService.destroy(uploaded.publicId);
    throw err;
  }
  if (oldPublicId) await uploadService.destroy(oldPublicId);
  return withCount(cat);
}

export async function deleteCategory(id) {
  const cat = await findOr404(id);
  // v1.2 (§6.6): blocked while any product — archived included — references it. Nothing cascades.
  const [count, archivedCount] = await Promise.all([
    Product.countDocuments({ category: cat._id }),
    Product.countDocuments({ category: cat._id, isArchived: true }),
  ]);
  if (count) {
    const noun = `product${count === 1 ? '' : 's'}`;
    throw new AppError(409, 'CATEGORY_HAS_PRODUCTS', `Move or delete the ${count} ${noun} in this category first`, [
      {
        field: 'products',
        count,
        archivedCount,
        message: `${count} ${noun} use${count === 1 ? 's' : ''} this category${archivedCount ? ` (${archivedCount} archived)` : ''}`,
      },
    ]);
  }
  await Category.deleteOne({ _id: cat._id });
  if (cat.image?.publicId) await uploadService.destroy(cat.image.publicId);
}
