import { z } from 'zod';
import { ALLERGENS, DIETARY_TAGS, PRODUCT_SORTS } from '../config/business.js';
import { atLeastOne, atLeastOneMsg, csv, objectId, pagination, trueOnly } from './common.js';

const optionList = z.array(z.string().trim().min(1).max(40)).max(10);

const variantSchema = z.object({
  _id: objectId.optional(),
  label: z.string().trim().min(1).max(30),
  weightGrams: z.number().int().min(1).max(10000).optional().nullable(),
  price: z.number().int('Price must be a whole number of rupees').min(1).max(100000),
});

const variantsSchema = z
  .array(variantSchema)
  .min(1, 'At least one variant is required')
  .max(6, 'At most 6 variants')
  .refine((vs) => new Set(vs.map((v) => v.label.toLowerCase())).size === vs.length, { message: 'Variant labels must be unique' });

const productFields = {
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(10).max(2000),
  category: objectId,
  variants: variantsSchema,
  flavors: optionList,
  sponges: optionList,
  frostings: optionList,
  allowsInscription: z.boolean(),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).max(DIETARY_TAGS.length),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
  ingredients: z.array(z.string().trim().min(1).max(60)).max(30),
  tags: z.array(z.string().trim().min(1).max(30)).max(15),
  shelfLifeDays: z.number().int().min(0).max(60),
  leadTimeHours: z.number().int().min(0).max(168),
  stock: z.number().int().min(0).max(9999),
  isActive: z.boolean(),
  isFeatured: z.boolean(),
  isSeasonal: z.boolean(),
};

export const createProductSchema = z.object({
  name: productFields.name,
  description: productFields.description,
  category: productFields.category,
  variants: productFields.variants,
  flavors: productFields.flavors.default([]),
  sponges: productFields.sponges.default([]),
  frostings: productFields.frostings.default([]),
  allowsInscription: productFields.allowsInscription.default(false),
  dietaryTags: productFields.dietaryTags.default([]),
  allergens: productFields.allergens.default([]),
  ingredients: productFields.ingredients.default([]),
  tags: productFields.tags.default([]),
  shelfLifeDays: productFields.shelfLifeDays.default(2),
  leadTimeHours: productFields.leadTimeHours.optional(), // default = settings.defaultLeadTimeHours
  stock: productFields.stock.default(0),
  isActive: productFields.isActive.default(true),
  isFeatured: productFields.isFeatured.default(false),
  isSeasonal: productFields.isSeasonal.default(false),
});

export const updateProductSchema = z
  .object(Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])))
  .refine(atLeastOne, atLeastOneMsg);

const slugItem = z.string().regex(/^[a-z0-9-]+$/, 'Invalid category slug');

export const listProductsQuery = z
  .object({
    ...pagination(48, 12),
    search: z.string().trim().min(2).max(50).optional(),
    category: csv(slugItem, 5).optional(),
    dietary: csv(z.enum(DIETARY_TAGS), 4).optional(),
    minPrice: z.coerce.number().int().min(0).max(100000).optional(),
    maxPrice: z.coerce.number().int().min(0).max(100000).optional(),
    minRating: z.coerce.number().min(1).max(5).optional(),
    featured: trueOnly.optional(),
    seasonal: trueOnly.optional(),
    inStock: trueOnly.optional(),
    sort: z.enum(PRODUCT_SORTS).default('newest'),
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice must be less than or equal to maxPrice',
    path: ['minPrice'],
  });

export const idOrSlugParams = z.object({
  idOrSlug: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9-]+$/, 'Invalid id or slug'),
});
export const imageParams = z.object({ id: objectId, imageId: objectId });
export const reorderImagesSchema = z.object({ imageIds: z.array(objectId).min(1).max(8) });
export const stockSchema = z.object({ stock: z.number().int().min(0).max(9999) });
export const togglesSchema = z
  .object({ isActive: z.boolean().optional(), isFeatured: z.boolean().optional(), isSeasonal: z.boolean().optional() })
  .refine(atLeastOne, { message: 'At least one toggle is required', path: ['_'] });
export const uploadMetaSchema = z.object({ alt: z.string().trim().max(120).optional() });

export const adminListProductsQuery = z.object({
  ...pagination(100, 20),
  search: z.string().trim().min(1).max(50).optional(),
  category: z.string().trim().max(60).regex(/^[A-Za-z0-9-]+$/, 'Invalid category').optional(),
  status: z.enum(['active', 'inactive', 'archived', 'all']).default('all'),
  lowStock: trueOnly.optional(),
  featured: trueOnly.optional(),
  sort: z.enum(['newest', 'name', 'stock_asc', 'best_selling', 'price_asc']).default('newest'),
});
