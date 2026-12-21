import { esewaService } from '../services/esewa.service.js';
import * as cartService from '../services/cart.service.js';
import { startFirstKhaltiAttempt } from '../services/khaltiPayment.service.js';
import { startFirstStripeAttempt } from '../services/stripePayment.service.js';
import * as orderService from '../services/order.service.js';
import { computeSlots } from '../services/slot.service.js';
import { sendSuccess } from '../utils/response.js';
import { serializeOrder } from '../utils/serializers.js';
import AppError from '../utils/AppError.js';

const isAdmin = (req) => req.user.role === 'admin';

export async function slots(req, res) {
  const { fulfillmentType, from, days } = req.validatedQuery;
  const { settings } = req;
  if (fulfillmentType === 'delivery' ? !settings.deliveryEnabled : !settings.pickupEnabled) {
    throw new AppError(400, 'FULFILLMENT_UNAVAILABLE', `${fulfillmentType === 'delivery' ? 'Delivery' : 'Pickup'} is currently unavailable`);
  }
  const cart = await cartService.getCart(req.user._id, fulfillmentType);
  if (!cart.items.length) throw new AppError(400, 'EMPTY_CART', 'Your cart is empty');
  const data = await computeSlots({ fulfillmentType, leadTimeHours: cart.leadTimeHours, from, days, settings });
  sendSuccess(res, { data });
}

export async function create(req, res) {
  let order = await orderService.createOrder(req.user, req.body);
  let payment = null;
  let message = 'Order placed';
  if (order.paymentMethod === 'eSewa') {
    payment = esewaService.buildPaymentPayload(order);
    message = 'Order created. Redirecting to eSewa…';
  } else if (order.paymentMethod === 'Khalti') {
    // Gateway failure never loses the order: payment.paymentUrl null + payment.error (contract §10.2)
    ({ order, payment } = await startFirstKhaltiAttempt(order));
    message = payment.paymentUrl ? 'Order created. Redirecting to Khalti…' : 'Order created. Khalti is unavailable right now — retry or switch to Cash on Delivery.';
  } else if (order.paymentMethod === 'Stripe') {
    ({ order, payment } = await startFirstStripeAttempt(order));
    message = payment.paymentUrl ? 'Order created. Redirecting to Stripe…' : 'Order created. Card payment is unavailable right now — retry or switch to Cash on Delivery.';
  }
  sendSuccess(res, { status: 201, message, data: { order: serializeOrder(order), payment } });
}

export async function myOrders(req, res) {
  const { data, pagination } = await orderService.listMyOrders(req.user._id, req.validatedQuery);
  sendSuccess(res, { data, meta: { pagination } });
}

export async function getOne(req, res) {
  const order = await orderService.getOrderForUser(req.user, req.validatedParams.id);
  sendSuccess(res, { data: { order: serializeOrder(order, { admin: isAdmin(req) }) } });
}

export async function cancel(req, res) {
  const order = await orderService.customerCancel(req.user, req.validatedParams.id, req.body.reason);
  sendSuccess(res, { message: 'Order cancelled', data: { order: serializeOrder(order, { admin: isAdmin(req) }) } });
}

export async function switchToCod(req, res) {
  const order = await orderService.switchToCod(req.user, req.validatedParams.id);
  sendSuccess(res, { message: 'Switched to Cash on Delivery', data: { order: serializeOrder(order) } });
}

export async function reorder(req, res) {
  const order = await orderService.getOrderForUser({ _id: req.user._id, role: 'customer' }, req.validatedParams.id);
  const { cart, skipped, added } = await cartService.reorderIntoCart(req.user._id, order);
  sendSuccess(res, {
    message: added ? `${added} item(s) added to your cart` : 'No items could be added',
    data: { cart, skipped },
  });
}

// ----- Admin -----
export async function adminUpdateStatus(req, res) {
  const order = await orderService.adminUpdateStatus(req.user, req.validatedParams.id, req.body);
  sendSuccess(res, { message: `Order status updated to ${order.status}`, data: { order: serializeOrder(order, { admin: true }) } });
}

export async function adminMarkPaid(req, res) {
  const order = await orderService.markCodPaid(req.user, req.validatedParams.id);
  sendSuccess(res, { message: 'Order marked as paid', data: { order: serializeOrder(order, { admin: true }) } });
}

export async function adminMarkRefunded(req, res) {
  const order = await orderService.markRefunded(req.user, req.validatedParams.id, req.body.note);
  sendSuccess(res, { message: 'Order marked as refunded', data: { order: serializeOrder(order, { admin: true }) } });
}

