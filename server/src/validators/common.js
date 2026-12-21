import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const idParams = z.object({ id: objectId });

export const page = z.coerce.number().int().min(1).default(1);
export const limit = (max, def) => z.coerce.number().int().min(1).max(max).default(def);
export const pagination = (max, def) => ({ page, limit: limit(max, def) });

export const trueOnly = z.literal('true').transform(() => true);

/** Comma-separated list → array of trimmed non-empty strings, validated by itemSchema. */
export const csv = (itemSchema, max = 10) =>
  z
    .string()
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(itemSchema).max(max));

export const PHONE_RE = /^(\+977)?9[78]\d{8}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Optional phone: "" → undefined. */
export const optionalPhone = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim() : v),
  z.string().regex(PHONE_RE, 'Invalid Nepali mobile number').optional(),
);

export const atLeastOne = (o) => Object.values(o).some((v) => v !== undefined);
export const atLeastOneMsg = { message: 'At least one field is required', path: ['_'] };
