import mongoose from 'mongoose';
import { MAX_CART_LINES, MAX_LINE_QTY } from '../config/business.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const cartItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    quantity: { type: Number, required: true, min: 1, max: MAX_LINE_QTY, validate: Number.isInteger },
    flavor: { type: String, trim: true, maxlength: 40, default: '' },
    sponge: { type: String, trim: true, maxlength: 40, default: '' },
    frosting: { type: String, trim: true, maxlength: 40, default: '' },
    // Hard cap 120; services enforce settings.inscriptionMaxLength (SPEC §17.1)
    inscription: { type: String, trim: true, maxlength: 120, default: '' },
  },
  { _id: true, timestamps: true, id: false },
);

const cartSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: {
      type: [cartItemSchema],
      default: [],
      validate: [(a) => a.length <= MAX_CART_LINES, `Maximum ${MAX_CART_LINES} cart lines`],
    },
    couponCode: { type: String, uppercase: true, trim: true, default: null },
  },
  // optimisticConcurrency: saves based on a stale read throw VersionError (retried in cart.service withCart)
  { timestamps: true, id: false, optimisticConcurrency: true, toJSON: jsonOptions() },
);

export const Cart = mongoose.models.Cart || mongoose.model('Cart', cartSchema);
export default Cart;
