import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AUTO_EXPIRE_REASON, isOnlineMethod, ONLINE_PAYMENT_METHODS } from '../config/business.js';
import Cart from '../models/Cart.js';
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import { escapeRegex } from '../utils/helpers.js';
import { buildPagination } from '../utils/response.js';
import { isCityServiceable, serializeOrderSummary } from '../utils/serializers.js';
import { addDays, slotStart, todayNpt, yymmddNpt } from '../utils/time.js';
import { getOrCreateCart, priceCart } from './cart.service.js';
import { incrementCouponUsage, releaseCouponUsage, validateCouponOrThrow } from './coupon.service.js';
import { notify } from './email.service.js';
import { checkAvailability, decrementStock, restock, aggregateByProduct } from './stock.service.js';
import { getSettings } from './settings.service.js';
import { countSlot, slotsFor } from './slot.service.js';

const ORDER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateOrderNumber(now = new Date()) {
  const bytes = crypto.randomBytes(5);
  let suffix = '';
  for (let i = 0; i < 5; i += 1) suffix += ORDER_CHARS[bytes[i] % ORDER_CHARS.length];
  return `BK-${yymmddNpt(now)}-${suffix}`;
}

const notFound = () => new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

/** Owner (or admin) access; non-owners get 404 to avoid revealing existence. */
export async function getOrderForUser(user, orderId) {
  if (!mongoose.isValidObjectId(orderId)) throw notFound();
  const order = await Order.findById(orderId);
  if (!order) throw notFound();
  if (user.role !== 'admin' && String(order.user) !== String(user._id)) throw notFound();
  return order;
}

/** Place an order from the user's server cart — API_CONTRACT §10.2. */
export async function createOrder(user, body, now = new Date()) {
  const { fulfillmentType, scheduledDate, timeSlot, paymentMethod, notes } = body;
  const settings = await getSettings(); // read once per request (SPEC §17.2)

  // 4a (v1.2). Settings-driven availability; checked first like the old static validation.
  if (fulfillmentType === 'delivery' ? !settings.deliveryEnabled : !settings.pickupEnabled) {
    throw new AppError(400, 'FULFILLMENT_UNAVAILABLE', `${fulfillmentType === 'delivery' ? 'Delivery' : 'Pickup'} is currently unavailable`);
  }
  const methodEnabled = { eSewa: settings.esewaEnabled, Khalti: settings.khaltiEnabled, Stripe: settings.stripeEnabled, COD: settings.codEnabled };
  if (!methodEnabled[paymentMethod]) {
    throw new AppError(400, 'PAYMENT_METHOD_UNAVAILABLE', `${{ COD: 'Cash on Delivery', Stripe: 'Card payment' }[paymentMethod] || paymentMethod} is currently unavailable`);
  }
  if (!slotsFor(settings, fulfillmentType).includes(timeSlot)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', [
      { field: 'timeSlot', message: `Invalid time slot for ${fulfillmentType}` },
    ]);
  }

  // 1. Cart
  const cart = await getOrCreateCart(user._id);
  if (!cart.items.length) throw new AppError(400, 'EMPTY_CART', 'Your cart is empty');
  const { cart: priced, lines, removedItems } = await priceCart(cart, { fulfillmentType, settings });
  if (removedItems.length) {
    throw new AppError(409, 'CART_CHANGED', 'Some items in your cart are no longer available', removedItems.map((r) => ({ field: 'items', ...r, message: r.reason })));
  }
  if (!lines.length) throw new AppError(400, 'EMPTY_CART', 'Your cart is empty');

  // Address
  let address;
  if (fulfillmentType === 'delivery') {
    if (body.addressId) {
      const saved = user.addresses.id(body.addressId);
      if (!saved) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
      const { label, fullName, phone, street, area, city, landmark } = saved;
      address = { label, fullName, phone, street, area, city, landmark: landmark || '' };
    } else {
      address = { label: '', landmark: '', ...body.address };
    }
    // City serviceability is an action-time policy: current settings, saved and inline addresses alike.
    if (!isCityServiceable(address.city, settings)) {
      throw new AppError(400, 'CITY_NOT_SERVICEABLE', `Sorry, we don't deliver to ${address.city} yet`, [
        { field: 'city', message: `We currently deliver only to ${settings.serviceableCities.join(', ')}` },
      ]);
    }
  }

  // 2. Coupon (re-validated — a stored coupon that became invalid fails the checkout)
  let coupon = null;
  if (priced.couponError) throw new AppError(400, priced.couponError.code, priced.couponError.message);
  if (cart.couponCode || priced.coupon) {
    ({ coupon } = await validateCouponOrThrow(priced.coupon?.code || cart.couponCode, priced.pricing.subtotal));
  }

  // 3. Pricing (server-computed from DB prices + settings; client totals are never read)
  const pricing = priced.pricing;
  if (fulfillmentType === 'delivery' && pricing.taxableAmount < settings.minDeliveryOrder) {
    throw new AppError(400, 'MIN_ORDER_NOT_MET', `Local delivery requires a minimum order of Rs. ${settings.minDeliveryOrder}`);
  }

  // 4. Date window, lead time, capacity
  const today = todayNpt(now);
  if (scheduledDate < today || scheduledDate > addDays(today, settings.bookingWindowDays)) {
    throw new AppError(400, 'DATE_OUT_OF_RANGE', `Choose a date between today and ${settings.bookingWindowDays} days from now`);
  }
  const leadMs = priced.leadTimeHours * 3600 * 1000;
  if (slotStart(scheduledDate, timeSlot).getTime() < now.getTime() + leadMs) {
    throw new AppError(400, 'LEAD_TIME_VIOLATION', `Your cart needs at least ${priced.leadTimeHours}h notice. Please choose a later slot.`);
  }
  if ((await countSlot(fulfillmentType, scheduledDate, timeSlot)) >= settings.slotCapacity) {
    throw new AppError(409, 'SLOT_UNAVAILABLE', 'That time slot is fully booked. Please choose another.');
  }

  const items = lines.map((l) => ({
    product: l.product._id,
    name: l.product.name,
    slug: l.product.slug,
    image: l.product.images?.[0]?.url || '',
    variantId: l.variant._id,
    variantLabel: l.variant.label,
    flavor: l.flavor || '',
    sponge: l.sponge || '',
    frosting: l.frosting || '',
    inscription: l.inscription || '',
    unitPrice: l.variant.price,
    quantity: l.quantity,
    lineTotal: l.variant.price * l.quantity,
    leadTimeHours: l.product.leadTimeHours || 0,
    dietaryTags: [...(l.product.dietaryTags || [])],
    allergens: [...(l.product.allergens || [])],
  }));

  // 5. Stock
  const isCOD = paymentMethod === 'COD';
  let stockDecremented = false;
  let couponCounted = false;
  if (isCOD) {
    const res = await decrementStock(items);
    if (!res.ok) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', res.failures);
    stockDecremented = true;
    // 6. Coupon usage
    if (coupon) {
      couponCounted = await incrementCouponUsage(coupon._id);
      if (!couponCounted) {
        await restock(aggregateByProduct(items));
        throw new AppError(400, 'COUPON_USAGE_LIMIT', `Coupon ${coupon.code} has reached its usage limit`);
      }
    }
  } else {
    const failures = await checkAvailability(items);
    if (failures.length) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', failures);
  }

  // 7. Create order (retry order-number collisions)
  const base = {
    user: user._id,
    customer: { name: user.name, email: user.email, phone: user.phone || address?.phone || '' },
    items,
    fulfillment: {
      type: fulfillmentType,
      scheduledDate,
      timeSlot,
      ...(address ? { address } : {}),
      ...(fulfillmentType === 'pickup' ? { pickupLocation: settings.pickupAddress } : {}),
    },
    pricing: {
      subtotal: pricing.subtotal,
      couponCode: coupon ? coupon.code : null,
      discount: pricing.discount,
      taxableAmount: pricing.taxableAmount,
      taxRate: pricing.taxRate,
      pricesIncludeTax: pricing.pricesIncludeTax,
      tax: pricing.tax,
      deliveryFee: pricing.deliveryFee,
      total: pricing.total,
    },
    coupon: coupon ? coupon._id : null,
    couponCounted,
    paymentMethod,
    paymentStatus: 'Pending',
    isPaid: false,
    status: 'Pending',
    statusHistory: [{ status: 'Pending', at: now, by: user._id, byRole: 'customer', note: 'Order placed' }],
    notes: notes || '',
    stockDecremented,
    expiresAt: isCOD ? null : new Date(now.getTime() + settings.onlinePaymentWindowMinutes * 60 * 1000),
  };

  let order;
  try {
    for (let attempt = 0; attempt < 5 && !order; attempt += 1) {
      const orderNumber = generateOrderNumber(now);
      const doc = { ...base, orderNumber };
      if (paymentMethod === 'eSewa') {
        const uuid = `${orderNumber}-1`;
        doc.esewa = { transactionUuid: uuid, attempts: [{ transactionUuid: uuid, createdAt: now }] };
      }
      try {
        // eslint-disable-next-line no-await-in-loop
        order = await Order.create(doc);
      } catch (err) {
        if (!(err?.code === 11000 && attempt < 4)) throw err;
      }
    }
  } catch (err) {
    if (stockDecremented) await restock(aggregateByProduct(items));
    if (couponCounted) await releaseCouponUsage(coupon._id);
    throw err;
  }

  // 8. Clear cart
  // Atomic clear (not a versioned save) so a concurrent cart edit can't make checkout fail.
  await Cart.updateOne({ _id: cart._id }, { $set: { items: [], couponCode: null }, $inc: { __v: 1 } });

  // 9. Email (COD now; online methods at verified payment). Khalti / Stripe initiate runs in the controller.
  if (isCOD) notify.orderConfirmation(order);
  return order;
}

export async function listMyOrders(userId, { page, limit, status }) {
  const filter = { user: userId, ...(status ? { status } : {}) };
  const [rows, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  return { data: rows.map((o) => serializeOrderSummary(o)), pagination: buildPagination(page, limit, total) };
}

/**
 * Cancel with side effects (SPEC §9): restock if decremented, release coupon, Paid → Refund Due.
 * Atomic on the status precondition. Returns the updated order doc.
 */
export async function cancelOrder(orderId, { allowedFrom, byUserId = null, byRole, reason = '', sendEmail = true, now = new Date() }) {
  const note = reason || (byRole === 'customer' ? 'Cancelled by customer' : 'Cancelled');
  const updated = await Order.findOneAndUpdate(
    { _id: orderId, status: { $in: allowedFrom } },
    {
      $set: { status: 'Cancelled', cancelledAt: now, cancelReason: String(reason || '').slice(0, 200) },
      $push: { statusHistory: { status: 'Cancelled', at: now, by: byUserId, byRole, note: note.slice(0, 300) } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) return null;

  if (updated.stockDecremented) {
    const res = await Order.updateOne({ _id: orderId, stockDecremented: true }, { $set: { stockDecremented: false } });
    if (res.modifiedCount) await restock(aggregateByProduct(updated.items));
  }
  if (updated.couponCounted && updated.coupon) {
    const res = await Order.updateOne({ _id: orderId, couponCounted: true }, { $set: { couponCounted: false } });
    if (res.modifiedCount) await releaseCouponUsage(updated.coupon);
  }
  await Order.updateOne({ _id: orderId, isPaid: true, paymentStatus: 'Paid' }, { $set: { paymentStatus: 'Refund Due' } });

  const fresh = await Order.findById(orderId);
  if (sendEmail) notify.orderStatusUpdate(fresh, { note: reason });
  return fresh;
}

export async function customerCancel(user, orderId, reason) {
  const order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  // Action-time policy: settings current at the moment of the cancel (SPEC §17.2).
  const allowed = (await getSettings()).customerCancellableStatuses || [];
  const msg = allowed.length
    ? `Only ${allowed.join(' or ').toLowerCase()} orders can be cancelled`
    : 'Orders can no longer be cancelled online. Please contact us.';
  if (!allowed.includes(order.status)) throw new AppError(409, 'ORDER_NOT_CANCELLABLE', msg);
  const updated = await cancelOrder(order._id, { allowedFrom: allowed, byUserId: user._id, byRole: 'customer', reason });
  if (!updated) throw new AppError(409, 'ORDER_NOT_CANCELLABLE', msg);
  return updated;
}

const switchNote = (method) => `Payment method switched from ${method} to Cash on Delivery`;

/** Map an order's state to the §10.7 precondition error (in the contract's order). */
function switchToCodError(order, settings, now) {
  if (!isOnlineMethod(order.paymentMethod)) return new AppError(400, 'INVALID_PAYMENT_METHOD', 'Only unpaid online-payment orders can be switched');
  if (order.isPaid) return new AppError(409, 'ORDER_ALREADY_PAID', 'This order is already paid');
  if (order.status !== 'Pending') return new AppError(409, 'ORDER_NOT_PAYABLE', 'This order can no longer be changed');
  if (!order.expiresAt || order.expiresAt <= now) return new AppError(410, 'ORDER_EXPIRED', 'The payment window for this order has expired');
  if (!settings.codEnabled) return new AppError(400, 'PAYMENT_METHOD_UNAVAILABLE', 'Cash on Delivery is currently unavailable');
  return null;
}

/**
 * POST /orders/:id/switch-to-cod — API_CONTRACT §10.7, SPEC §17.7. Owner only.
 * Atomic claim (also claims stockDecremented so a concurrent late eSewa verify can't decrement twice),
 * COD stock decrement with rollback, best-effort coupon count, history note, COD confirmation email.
 */
export async function switchToCod(user, orderId, now = new Date()) {
  const order = await getOrderForUser({ _id: user._id, role: 'customer' }, orderId);
  const settings = await getSettings();
  const pre = switchToCodError(order, settings, now);
  if (pre) throw pre;

  const originalExpiresAt = order.expiresAt;
  const originalMethod = order.paymentMethod;
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      user: user._id,
      paymentMethod: order.paymentMethod,
      isPaid: false,
      status: 'Pending',
      expiresAt: { $gt: now },
      stockDecremented: false,
    },
    { $set: { paymentMethod: 'COD', paymentStatus: 'Pending', expiresAt: null, stockDecremented: true } },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    const current = await Order.findById(order._id);
    throw switchToCodError(current, settings, now) || new AppError(409, 'ORDER_NOT_PAYABLE', 'This order changed in the meantime. Please refresh.');
  }

  // COD stock path
  const dec = await decrementStock(claimed.items);
  if (!dec.ok) {
    const reverted = await Order.updateOne(
      { _id: order._id, paymentMethod: 'COD', isPaid: false },
      { $set: { paymentMethod: originalMethod, expiresAt: originalExpiresAt, stockDecremented: false } },
    );
    if (!reverted.modifiedCount) {
      // A late eSewa payment landed meanwhile and relied on our stock claim: flag it for the admin.
      await Order.updateOne(
        { _id: order._id },
        {
          $set: { stockDecremented: false, stockShortfall: true },
          $push: { statusHistory: { status: 'Pending', at: now, by: null, byRole: 'system', note: 'Stock shortfall at payment — contact customer' } },
        },
      );
    }
    throw new AppError(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', dec.failures);
  }

  // Coupon usage (failure ignored — the price was already agreed)
  if (claimed.coupon) {
    const couponClaim = await Order.updateOne({ _id: order._id, couponCounted: false }, { $set: { couponCounted: true } });
    if (couponClaim.modifiedCount) {
      const counted = await incrementCouponUsage(claimed.coupon);
      if (!counted) await Order.updateOne({ _id: order._id }, { $set: { couponCounted: false } });
    }
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id },
    { $push: { statusHistory: { status: 'Pending', at: now, by: user._id, byRole: 'customer', note: switchNote(originalMethod) } } },
    { returnDocument: 'after' },
  );
  if (updated.paymentMethod === 'COD') notify.orderConfirmation(updated);
  return updated;
}

const TRANSITIONS = {
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Baking', 'Cancelled'],
  Baking: ['Out for Delivery', 'Ready for Pickup', 'Cancelled'],
  'Out for Delivery': ['Delivered'],
  'Ready for Pickup': ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

export function allowedNextStatuses(order) {
  return (TRANSITIONS[order.status] || []).filter((s) => {
    if (s === 'Out for Delivery') return order.fulfillment.type === 'delivery';
    if (s === 'Ready for Pickup') return order.fulfillment.type === 'pickup';
    return true;
  });
}

/** Admin status change — SPEC §9. */
export async function adminUpdateStatus(admin, orderId, { status, note = '' }, now = new Date()) {
  if (!mongoose.isValidObjectId(orderId)) throw notFound();
  const order = await Order.findById(orderId);
  if (!order) throw notFound();
  const allowed = allowedNextStatuses(order);
  if (!allowed.includes(status)) {
    throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot change from ${order.status} to ${status}`, [
      { field: 'status', message: `Cannot change from ${order.status} to ${status}`, allowed },
    ]);
  }
  if (status === 'Confirmed' && isOnlineMethod(order.paymentMethod) && !order.isPaid) {
    throw new AppError(409, 'PAYMENT_REQUIRED', `This ${order.paymentMethod} order has not been paid yet`);
  }
  const raceError = () =>
    new AppError(409, 'INVALID_STATUS_TRANSITION', 'Order status changed in the meantime. Please refresh.', [
      { field: 'status', message: 'Order status changed in the meantime', allowed: [] },
    ]);

  if (status === 'Cancelled') {
    const updated = await cancelOrder(order._id, { allowedFrom: [order.status], byUserId: admin._id, byRole: 'admin', reason: note });
    if (!updated) throw raceError();
    return updated;
  }
  const $set = { status };
  if (status === 'Delivered') $set.deliveredAt = now;
  const filter = { _id: order._id, status: order.status };
  if (status === 'Confirmed' && isOnlineMethod(order.paymentMethod)) filter.isPaid = true;
  const updated = await Order.findOneAndUpdate(
    filter,
    { $set, $push: { statusHistory: { status, at: now, by: admin._id, byRole: 'admin', note } } },
    { returnDocument: 'after' },
  );
  if (!updated) throw raceError();
  notify.orderStatusUpdate(updated, { note });
  return updated;
}

export async function markCodPaid(admin, orderId, now = new Date()) {
  if (!mongoose.isValidObjectId(orderId)) throw notFound();
  const order = await Order.findById(orderId);
  if (!order) throw notFound();
  if (order.paymentMethod !== 'COD') throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'Only Cash on Delivery orders can be marked paid');
  if (order.isPaid) throw new AppError(409, 'ORDER_ALREADY_PAID', 'Order is already paid');
  if (order.status === 'Cancelled') throw new AppError(409, 'ORDER_NOT_PAYABLE', 'Cancelled orders cannot be marked paid');
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, isPaid: false, status: { $ne: 'Cancelled' } },
    {
      $set: { isPaid: true, paidAt: now, paymentStatus: 'Paid' },
      $push: { statusHistory: { status: order.status, at: now, by: admin._id, byRole: 'admin', note: 'COD payment received' } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'ORDER_ALREADY_PAID', 'Order is already paid');
  notify.orderStatusUpdate(updated, { variant: 'paymentReceived', note: 'COD payment received' });
  return updated;
}

export async function markRefunded(admin, orderId, note = '', now = new Date()) {
  if (!mongoose.isValidObjectId(orderId)) throw notFound();
  const order = await Order.findById(orderId);
  if (!order) throw notFound();
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, paymentStatus: 'Refund Due' },
    {
      $set: { paymentStatus: 'Refunded', refundedAt: now },
      $push: { statusHistory: { status: order.status, at: now, by: admin._id, byRole: 'admin', note: note || 'Refund processed' } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'REFUND_NOT_DUE', 'This order has no refund due');
  notify.orderStatusUpdate(updated, { variant: 'refundProcessed', note: note || 'Refund processed' });
  return updated;
}

/**
 * Auto-cancel unpaid online (eSewa / Khalti / Stripe) orders past expiresAt (SPEC §8.1). No email. Returns number expired.
 * Scheduled every 5 minutes from server.js only.
 */
export async function expireStaleEsewaOrders(now = new Date()) {
  const res = await Order.updateMany(
    { paymentMethod: { $in: ONLINE_PAYMENT_METHODS }, isPaid: false, status: 'Pending', expiresAt: { $lt: now } },
    {
      $set: { status: 'Cancelled', paymentStatus: 'Failed', cancelReason: AUTO_EXPIRE_REASON, cancelledAt: now },
      $push: { statusHistory: { status: 'Cancelled', at: now, by: null, byRole: 'system', note: AUTO_EXPIRE_REASON } },
    },
  );
  return res.modifiedCount || 0;
}

export const orderSearchRegex = (s) => ({
  $or: [{ orderNumber: { $regex: `^${escapeRegex(s)}`, $options: 'i' } }, { 'customer.email': { $regex: escapeRegex(s), $options: 'i' } }],
});
