import mongoose from 'mongoose';
import { SETTINGS_KEY, settingsDefaults as d } from '../config/settingsDefaults.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const int = (def, min, max) => ({
  type: Number,
  default: def,
  min,
  max,
  validate: { validator: Number.isInteger, message: '{PATH} must be a whole number' },
});
const urlOrEmpty = {
  type: String,
  trim: true,
  maxlength: 300,
  default: '',
  match: [/^(https:\/\/\S+)?$/, 'Must be an https:// URL'],
};

// SPEC §17.2 — singleton document { key: 'default' }. Cross-field rules live in the zod PUT schema.
const storeSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: SETTINGS_KEY, immutable: true },

    deliveryEnabled: { type: Boolean, default: d.deliveryEnabled },
    pickupEnabled: { type: Boolean, default: d.pickupEnabled },
    deliveryFee: int(d.deliveryFee, 0, 5000),
    freeDeliveryThreshold: {
      type: Number,
      default: d.freeDeliveryThreshold,
      min: 0,
      max: 100000,
      validate: { validator: (v) => v === null || Number.isInteger(v), message: 'Must be a whole number or null' },
    },
    minDeliveryOrder: int(d.minDeliveryOrder, 0, 100000),
    taxRate: { type: Number, default: d.taxRate, min: 0, max: 0.5 },
    pricesIncludeTax: { type: Boolean, default: d.pricesIncludeTax },
    serviceableCities: { type: [String], default: () => [...d.serviceableCities] },
    esewaEnabled: { type: Boolean, default: d.esewaEnabled },
    khaltiEnabled: { type: Boolean, default: d.khaltiEnabled },
    stripeEnabled: { type: Boolean, default: d.stripeEnabled },
    codEnabled: { type: Boolean, default: d.codEnabled },

    defaultLeadTimeHours: int(d.defaultLeadTimeHours, 0, 168),
    minPrepHours: int(d.minPrepHours, 0, 72),
    bookingWindowDays: int(d.bookingWindowDays, 1, 60),
    deliverySlots: { type: [String], default: () => [...d.deliverySlots] },
    pickupSlots: { type: [String], default: () => [...d.pickupSlots] },
    slotCapacity: int(d.slotCapacity, 1, 500),

    storeName: { type: String, trim: true, minlength: 2, maxlength: 60, default: d.storeName },
    pickupAddress: { type: String, trim: true, minlength: 5, maxlength: 200, default: d.pickupAddress },
    storeHoursText: { type: String, trim: true, maxlength: 120, default: d.storeHoursText },
    contact: {
      phone: { type: String, trim: true, maxlength: 20, default: '' },
      email: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
      whatsapp: { type: String, trim: true, maxlength: 20, default: '' },
    },
    social: { instagram: urlOrEmpty, facebook: urlOrEmpty, tiktok: urlOrEmpty },

    announcement: {
      enabled: { type: Boolean, default: d.announcement.enabled },
      text: { type: String, trim: true, maxlength: 160, default: d.announcement.text },
      linkUrl: { type: String, trim: true, maxlength: 300, default: d.announcement.linkUrl },
      linkLabel: { type: String, trim: true, maxlength: 40, default: d.announcement.linkLabel },
    },
    seasonalBanner: {
      enabled: { type: Boolean, default: d.seasonalBanner.enabled },
      eyebrow: { type: String, trim: true, maxlength: 40, default: d.seasonalBanner.eyebrow },
      title: { type: String, trim: true, maxlength: 80, default: d.seasonalBanner.title },
      body: { type: String, trim: true, maxlength: 300, default: d.seasonalBanner.body },
      couponCode: { type: String, trim: true, uppercase: true, maxlength: 20, default: d.seasonalBanner.couponCode },
      ctaLabel: { type: String, trim: true, maxlength: 30, default: d.seasonalBanner.ctaLabel },
      ctaUrl: { type: String, trim: true, maxlength: 300, default: d.seasonalBanner.ctaUrl },
    },

    lowStockThreshold: int(d.lowStockThreshold, 0, 1000),
    inscriptionMaxLength: int(d.inscriptionMaxLength, 10, 120),
    customerCancellableStatuses: {
      type: [{ type: String, enum: ['Pending', 'Confirmed'] }],
      default: () => [...d.customerCancellableStatuses],
    },
    onlinePaymentWindowMinutes: int(d.onlinePaymentWindowMinutes, 10, 120),

    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, id: false, minimize: false, toJSON: jsonOptions() },
);

export const StoreSettings = mongoose.models.StoreSettings || mongoose.model('StoreSettings', storeSettingsSchema);
export default StoreSettings;
