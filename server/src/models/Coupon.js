import mongoose from 'mongoose';
import { COUPON_TYPES } from '../config/business.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const couponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9]{3,20}$/ },
    description: { type: String, trim: true, maxlength: 140, default: '' },
    type: { type: String, enum: COUPON_TYPES, required: true },
    value: { type: Number, required: true, min: 1, validate: Number.isInteger },
    maxDiscount: { type: Number, min: 1, default: null },
    minOrderValue: { type: Number, min: 0, default: 0 },
    expiresAt: { type: Date, required: true },
    startsAt: { type: Date, default: Date.now },
    maxUses: { type: Number, min: 1, default: null },
    usedCount: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, id: false, toJSON: jsonOptions() },
);

couponSchema.index({ isActive: 1, expiresAt: 1 });

couponSchema.virtual('isExpired').get(function isExpired() {
  return this.expiresAt <= new Date();
});
couponSchema.virtual('isExhausted').get(function isExhausted() {
  return this.maxUses != null && this.usedCount >= this.maxUses;
});

couponSchema.pre('validate', function checkValue() {
  if (this.type === 'percentage' && (this.value < 1 || this.value > 90)) {
    this.invalidate('value', 'Percentage value must be between 1 and 90');
  }
  if (this.type === 'flat') {
    if (this.value > 100000) this.invalidate('value', 'Flat value must be at most 100000');
    if (this.maxDiscount != null) this.invalidate('maxDiscount', 'maxDiscount is only allowed for percentage coupons');
  }
});

export const Coupon = mongoose.models.Coupon || mongoose.model('Coupon', couponSchema);
export default Coupon;
