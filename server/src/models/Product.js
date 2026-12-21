import mongoose from 'mongoose';
import { ALLERGENS, DIETARY_TAGS, MAX_PRODUCT_IMAGES } from '../config/business.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const imageSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
    alt: { type: String, trim: true, maxlength: 120, default: '' },
  },
  { _id: true, id: false },
);

const variantSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 30 },
    weightGrams: { type: Number, min: 1, max: 10000 },
    price: {
      type: Number,
      required: true,
      min: 1,
      max: 100000,
      validate: { validator: Number.isInteger, message: 'Price must be a whole number of rupees' },
    },
  },
  { _id: true, id: false },
);

const intValidator = { validator: Number.isInteger, message: '{PATH} must be an integer' };

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    images: {
      type: [imageSchema],
      default: [],
      validate: [(a) => a.length <= MAX_PRODUCT_IMAGES, `Maximum ${MAX_PRODUCT_IMAGES} images`],
    },
    variants: {
      type: [variantSchema],
      validate: [(a) => a.length >= 1 && a.length <= 6, '1–6 variants required'],
    },
    flavors: { type: [String], default: [] },
    sponges: { type: [String], default: [] },
    frostings: { type: [String], default: [] },
    allowsInscription: { type: Boolean, default: false },
    dietaryTags: [{ type: String, enum: DIETARY_TAGS }],
    allergens: [{ type: String, enum: ALLERGENS }],
    ingredients: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    shelfLifeDays: { type: Number, min: 0, max: 60, default: 2 },
    leadTimeHours: { type: Number, min: 0, max: 168, default: 0, validate: intValidator },
    stock: { type: Number, min: 0, max: 9999, default: 0, validate: intValidator },
    soldCount: { type: Number, min: 0, default: 0 },
    minPrice: { type: Number, min: 0, default: 0 },
    ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },
    isSeasonal: { type: Boolean, default: false },
    // SPEC §17.6 — soft archive for products referenced by orders
    isArchived: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true, id: false, toJSON: jsonOptions() },
);

productSchema.index({ isActive: 1, category: 1, createdAt: -1 });
productSchema.index({ isActive: 1, minPrice: 1 });
productSchema.index({ isActive: 1, ratingAverage: -1 });
productSchema.index({ isActive: 1, soldCount: -1 });
productSchema.index({ isActive: 1, isFeatured: 1 });
productSchema.index({ dietaryTags: 1 });
productSchema.index({ stock: 1 });
productSchema.index({ isArchived: 1, isActive: 1 });

productSchema.virtual('primaryImage').get(function primaryImage() {
  return this.images?.[0]?.url ?? null;
});
// isLowStock is computed by serializers from settings.lowStockThreshold (SPEC §17.1).
productSchema.virtual('inStock').get(function inStock() {
  return this.stock > 0;
});
productSchema.virtual('leadTimeLabel').get(function leadTimeLabel() {
  return this.leadTimeHours > 0 ? `Requires ${this.leadTimeHours}h advance notice` : 'Available same day';
});

const cleanList = (arr, lower = false) => {
  const seen = new Set();
  const out = [];
  for (const raw of arr || []) {
    let v = String(raw).trim();
    if (lower) v = v.toLowerCase();
    const key = v.toLowerCase();
    if (v && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
};

productSchema.pre('validate', function normalise() {
  if (Array.isArray(this.variants) && this.variants.length) {
    this.minPrice = Math.min(...this.variants.map((v) => v.price));
    const labels = this.variants.map((v) => String(v.label).trim().toLowerCase());
    if (new Set(labels).size !== labels.length) {
      this.invalidate('variants', 'Variant labels must be unique');
    }
  }
  this.flavors = cleanList(this.flavors);
  this.sponges = cleanList(this.sponges);
  this.frostings = cleanList(this.frostings);
  this.ingredients = cleanList(this.ingredients);
  this.tags = cleanList(this.tags, true);
  this.dietaryTags = [...new Set(this.dietaryTags || [])];
  this.allergens = [...new Set(this.allergens || [])];
});

export const Product = mongoose.models.Product || mongoose.model('Product', productSchema);
export default Product;
