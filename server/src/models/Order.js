import mongoose from 'mongoose';
import { FULFILLMENT_TYPES, MAX_LINE_QTY, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '../config/business.js';
import { settingsDefaults } from '../config/settingsDefaults.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const orderItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    image: { type: String, default: '' },
    variantId: { type: Schema.Types.ObjectId, required: true },
    variantLabel: { type: String, required: true },
    flavor: { type: String, default: '' },
    sponge: { type: String, default: '' },
    frosting: { type: String, default: '' },
    inscription: { type: String, default: '' },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: MAX_LINE_QTY },
    lineTotal: { type: Number, required: true, min: 0 },
    leadTimeHours: { type: Number, default: 0 },
    // v1.2 snapshots for the kitchen slip (SPEC §17.8)
    dietaryTags: { type: [String], default: [] },
    allergens: { type: [String], default: [] },
  },
  { _id: true, id: false },
);

const statusHistorySchema = new Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    byRole: { type: String, enum: ['customer', 'admin', 'system'], required: true },
    note: { type: String, maxlength: 300, default: '' },
  },
  { _id: false, id: false },
);

const orderSchema = new Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    customer: { name: String, email: String, phone: String },
    items: { type: [orderItemSchema], validate: [(a) => a.length >= 1, 'Order needs at least one item'] },
    hasInscription: { type: Boolean, default: false },
    fulfillment: {
      type: { type: String, enum: FULFILLMENT_TYPES, required: true },
      scheduledDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
      timeSlot: { type: String, required: true },
      address: {
        label: String,
        fullName: String,
        phone: String,
        street: String,
        area: String,
        city: { type: String },
        landmark: String,
      },
      // v1.2: settings.pickupAddress snapshot for pickup orders
      pickupLocation: { type: String, default: null },
    },
    pricing: {
      subtotal: { type: Number, required: true, min: 0 },
      couponCode: { type: String, default: null },
      discount: { type: Number, default: 0, min: 0 },
      taxableAmount: { type: Number, min: 0 }, // subtotal − discount (set in pre-validate if absent)
      taxRate: { type: Number, default: settingsDefaults.taxRate, min: 0, max: 0.5 }, // always set by order.service
      pricesIncludeTax: { type: Boolean, default: false },
      tax: { type: Number, required: true, min: 0 },
      deliveryFee: { type: Number, required: true, min: 0 },
      total: { type: Number, required: true, min: 0 },
    },
    coupon: { type: Schema.Types.ObjectId, ref: 'Coupon', default: null },
    couponCounted: { type: Boolean, default: false },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'Pending' },
    isPaid: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    esewa: {
      transactionUuid: { type: String, default: null },
      attempts: [{ _id: false, transactionUuid: String, createdAt: { type: Date, default: Date.now } }],
      transactionCode: { type: String, default: null },
      refId: { type: String, default: null },
      verifiedAt: { type: Date, default: null },
    },
    // v1.3 Khalti KPG-2 attempt state (pidx = Khalti payment id)
    khalti: {
      pidx: { type: String, default: null },
      paymentUrl: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      attempt: { type: Number, default: 0 },
      attempts: [{ _id: false, pidx: String, purchaseOrderId: String, createdAt: { type: Date, default: Date.now } }],
      transactionId: { type: String, default: null },
      lookupStatus: { type: String, default: null },
      mobile: { type: String, default: null },
      verifiedAt: { type: Date, default: null },
    },
    // Stripe Checkout attempt state
    stripe: {
      sessionId: { type: String, default: null },
      url: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      attempt: { type: Number, default: 0 },
      attempts: [{ _id: false, sessionId: String, attemptId: String, createdAt: { type: Date, default: Date.now } }],
      paymentIntentId: { type: String, default: null },
      status: { type: String, default: null },
      verifiedAt: { type: Date, default: null },
    },
    expiresAt: { type: Date, default: null },
    status: { type: String, enum: ORDER_STATUSES, default: 'Pending' },
    statusHistory: [statusHistorySchema],
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    stockDecremented: { type: Boolean, default: false },
    stockShortfall: { type: Boolean, default: false },
    deliveredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, maxlength: 200, default: '' },
  },
  { timestamps: true, id: false, toJSON: jsonOptions() },
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
// SPEC asks for "unique sparse"; a sparse index still indexes explicit nulls (COD orders),
// so a partial index on string values is used to get the intended semantics.
orderSchema.index(
  { 'esewa.transactionUuid': 1 },
  { unique: true, partialFilterExpression: { 'esewa.transactionUuid': { $type: 'string' } } },
);
orderSchema.index({ 'esewa.attempts.transactionUuid': 1 });
orderSchema.index({ 'khalti.pidx': 1 }, { unique: true, partialFilterExpression: { 'khalti.pidx': { $type: 'string' } } });
orderSchema.index({ 'khalti.attempts.pidx': 1 });
orderSchema.index({ 'stripe.sessionId': 1 }, { unique: true, partialFilterExpression: { 'stripe.sessionId': { $type: 'string' } } });
orderSchema.index({ 'stripe.attempts.sessionId': 1 });
orderSchema.index({ 'fulfillment.scheduledDate': 1, 'fulfillment.timeSlot': 1, 'fulfillment.type': 1, status: 1 });
orderSchema.index({ paymentStatus: 1, paidAt: -1 });
orderSchema.index({ paymentMethod: 1, isPaid: 1, status: 1, expiresAt: 1 });
orderSchema.index({ hasInscription: 1, 'fulfillment.scheduledDate': 1 });

orderSchema.pre('validate', function orderInvariants() {
  this.hasInscription = (this.items || []).some((i) => i.inscription && i.inscription.trim());
  if (this.fulfillment?.type === 'delivery' && !this.fulfillment?.address?.city) {
    this.invalidate('fulfillment.address.city', 'Delivery address is required');
  }
  const p = this.pricing || {};
  if (p.subtotal != null) p.taxableAmount = p.subtotal - (p.discount || 0);
  const goods = p.pricesIncludeTax ? p.taxableAmount : p.taxableAmount + p.tax;
  if (p.total !== goods + p.deliveryFee) {
    this.invalidate('pricing.total', 'Pricing total does not add up');
  }
});

export const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);
export default Order;
