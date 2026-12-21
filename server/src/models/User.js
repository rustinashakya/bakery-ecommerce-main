import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { EMAIL_VERIFY_TTL_MS, MAX_ADDRESSES, PASSWORD_RESET_TTL_MIN, ROLES } from '../config/business.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;
export const BCRYPT_ROUNDS = 10;
const PHONE_RE = /^(\+977)?9[78]\d{8}$/;

const addressSchema = new Schema(
  {
    label: { type: String, trim: true, maxlength: 30, default: 'Home' },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    phone: { type: String, required: true, trim: true, match: PHONE_RE },
    street: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    area: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    // No enum (SPEC §17.1): serviceability is checked in services against settings.serviceableCities.
    city: { type: String, required: true, trim: true, minlength: 2, maxlength: 40 },
    landmark: { type: String, trim: true, maxlength: 120, default: '' },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true, timestamps: true, id: false },
);

const SENSITIVE = ['password', 'passwordResetToken', 'passwordResetExpires', 'passwordChangedAt', 'tokenVersion', 'emailVerifyToken', 'emailVerifyExpires'];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ROLES, default: 'customer' },
    phone: { type: String, trim: true, match: PHONE_RE, default: undefined },
    addresses: {
      type: [addressSchema],
      default: [],
      validate: [(a) => a.length <= MAX_ADDRESSES, `Maximum ${MAX_ADDRESSES} addresses`],
    },
    wishlist: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
    passwordChangedAt: { type: Date, select: false },
    // Incremented on every password change; embedded in the JWT (claim tv) and compared for equality.
    tokenVersion: { type: Number, default: 0, select: false },
    passwordResetToken: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
    isEmailVerified: { type: Boolean, default: false },
    emailVerifyToken: { type: String, select: false },
    emailVerifyExpires: { type: Date, select: false },
  },
  {
    timestamps: true,
    id: false,
    toJSON: jsonOptions((doc, ret) => SENSITIVE.forEach((k) => delete ret[k])),
    toObject: { versionKey: false },
  },
);

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ passwordResetToken: 1 }, { sparse: true });
userSchema.index({ emailVerifyToken: 1 }, { sparse: true });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
  if (!this.isNew) {
    this.passwordChangedAt = new Date();
    this.tokenVersion = (this.tokenVersion || 0) + 1;
  }
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(String(candidate), this.password);
};

userSchema.methods.createPasswordResetToken = function createPasswordResetToken() {
  const raw = crypto.randomBytes(32).toString('hex');
  this.passwordResetToken = crypto.createHash('sha256').update(raw).digest('hex');
  this.passwordResetExpires = new Date(Date.now() + PASSWORD_RESET_TTL_MIN * 60 * 1000);
  return raw;
};

/** True when a JWT's tv claim no longer matches (password changed after the token was issued). */
userSchema.methods.isTokenStale = function isTokenStale(tokenVersionClaim) {
  return (tokenVersionClaim ?? 0) !== (this.tokenVersion ?? 0);
};

export const hashResetToken = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex');

/** New email-verification link: `raw` goes in the email, `fields` (hash + expiry) on the user. */
export function createEmailVerifyToken() {
  const raw = crypto.randomBytes(32).toString('hex');
  return {
    raw,
    fields: { emailVerifyToken: hashResetToken(raw), emailVerifyExpires: new Date(Date.now() + EMAIL_VERIFY_TTL_MS) },
  };
}

export const User = mongoose.models.User || mongoose.model('User', userSchema);
export default User;
