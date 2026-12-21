import { z } from 'zod';
import { atLeastOne, atLeastOneMsg, objectId, optionalPhone, PHONE_RE } from './common.js';

export const nameSchema = z.string().trim().min(2, 'Name must be at least 2 characters').max(60);
export const emailSchema = z.string().trim().toLowerCase().max(254).email('Invalid email address');
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(64)
  .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, 'Password needs at least one uppercase, one lowercase and one number');

export const registerSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema, phone: optionalPhone });
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Password is required').max(128) });

export const updateMeSchema = z
  .object({
    name: nameSchema.optional(),
    phone: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim() : v),
      z.union([z.literal(''), z.string().regex(PHONE_RE, 'Invalid Nepali mobile number')]).optional(),
    ),
  })
  .refine(atLeastOne, atLeastOneMsg);

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1, 'Current password is required').max(128), newPassword: passwordSchema })
  .refine((o) => o.currentPassword !== o.newPassword, { message: 'New password must differ from the current one', path: ['newPassword'] });

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetParams = z.object({ token: z.string().regex(/^[a-f\d]{64}$/i, 'Invalid reset token') });
export const resetPasswordSchema = z.object({ password: passwordSchema });

const addressFields = {
  label: z.string().trim().max(30),
  fullName: z.string().trim().min(2).max(60),
  phone: z.string().trim().regex(PHONE_RE, 'Invalid Nepali mobile number'),
  street: z.string().trim().min(3).max(120),
  area: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(40), // serviceability checked in the service against settings
  landmark: z.string().trim().max(120),
};

/** Inline address object (order placement & address book). */
export const addressSchema = z.object({
  ...addressFields,
  label: addressFields.label.default('Home'),
  landmark: addressFields.landmark.default(''),
});

export const createAddressSchema = addressSchema.extend({ isDefault: z.boolean().default(false) });

export const updateAddressSchema = z
  .object({
    label: addressFields.label.optional(),
    fullName: addressFields.fullName.optional(),
    phone: addressFields.phone.optional(),
    street: addressFields.street.optional(),
    area: addressFields.area.optional(),
    city: addressFields.city.optional(),
    landmark: addressFields.landmark.optional(),
    isDefault: z.boolean().optional(),
  })
  .refine(atLeastOne, atLeastOneMsg);

export const addressParams = z.object({ addressId: objectId });
