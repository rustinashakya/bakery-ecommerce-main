import * as cartService from '../services/cart.service.js';
import { sendSuccess } from '../utils/response.js';

export async function getCart(req, res) {
  const cart = await cartService.getCart(req.user._id, req.validatedQuery.fulfillmentType);
  sendSuccess(res, { data: { cart } });
}

export async function addItem(req, res) {
  const cart = await cartService.addItem(req.user._id, req.body);
  sendSuccess(res, { message: 'Added to cart', data: { cart } });
}

export async function updateItem(req, res) {
  const cart = await cartService.updateItem(req.user._id, req.validatedParams.itemId, req.body.quantity);
  sendSuccess(res, { message: 'Cart updated', data: { cart } });
}

export async function removeItem(req, res) {
  const cart = await cartService.removeItem(req.user._id, req.validatedParams.itemId);
  sendSuccess(res, { message: 'Item removed', data: { cart } });
}

export async function clear(req, res) {
  const cart = await cartService.clearCart(req.user._id);
  sendSuccess(res, { message: 'Cart cleared', data: { cart } });
}

export async function applyCoupon(req, res) {
  const { cart, coupon } = await cartService.applyCoupon(req.user._id, req.body.code);
  sendSuccess(res, { message: `Coupon ${coupon.code} applied`, data: { cart } });
}

export async function removeCoupon(req, res) {
  const cart = await cartService.removeCoupon(req.user._id);
  sendSuccess(res, { message: 'Coupon removed', data: { cart } });
}

export async function merge(req, res) {
  const data = await cartService.mergeCart(req.user._id, req.body.items);
  sendSuccess(res, { message: 'Cart merged', data });
}

export async function quote(req, res) {
  const data = await cartService.quoteCart(req.body);
  sendSuccess(res, { data });
}
