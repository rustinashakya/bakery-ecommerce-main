import { z } from 'zod';
import { PASSWORD_RULE, PHONE_RULE } from '../config/business';

// Mirrors contract §4 validation so users get instant feedback; the server re-validates.
export const emailField = z.string().trim().toLowerCase().min(1, 'Enter your email').max(254).email('Enter a valid email address');
export const passwordField = z
  .string()
  .min(8, 'At least 8 characters')
  .max(64, 'At most 64 characters')
  .regex(PASSWORD_RULE, 'Use at least one uppercase letter, one lowercase letter and one number');
export const nameField = z.string().trim().min(2, 'At least 2 characters').max(60, 'At most 60 characters');
export const phoneField = z
  .string()
  .trim()
  .refine((v) => v === '' || PHONE_RULE.test(v), 'Enter a valid Nepali mobile number (98XXXXXXXX)');
