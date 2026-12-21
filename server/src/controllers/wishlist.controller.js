import * as wishlistService from '../services/wishlist.service.js';
import { sendSuccess } from '../utils/response.js';

export async function list(req, res) {
  sendSuccess(res, { data: { items: await wishlistService.getWishlist(req.user) } });
}

export async function add(req, res) {
  const wishlist = await wishlistService.addToWishlist(req.user, req.validatedParams.productId);
  sendSuccess(res, { message: 'Saved to wishlist', data: { wishlist } });
}

export async function remove(req, res) {
  const wishlist = await wishlistService.removeFromWishlist(req.user, req.validatedParams.productId);
  sendSuccess(res, { message: 'Removed from wishlist', data: { wishlist } });
}
