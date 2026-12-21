import * as reviewService from '../services/review.service.js';
import { sendSuccess } from '../utils/response.js';

export async function listForProduct(req, res) {
  const { data, meta } = await reviewService.listProductReviews(req.validatedParams.productId, req.validatedQuery);
  sendSuccess(res, { data, meta });
}

export async function eligibility(req, res) {
  sendSuccess(res, { data: await reviewService.eligibility(req.user._id, req.validatedParams.productId) });
}

export async function create(req, res) {
  const review = await reviewService.createReview(req.user, req.body);
  sendSuccess(res, { status: 201, message: 'Review posted', data: { review } });
}

export async function update(req, res) {
  const review = await reviewService.updateReview(req.user, req.validatedParams.id, req.body);
  sendSuccess(res, { message: 'Review updated', data: { review } });
}

export async function remove(req, res) {
  await reviewService.deleteReview(req.user, req.validatedParams.id);
  sendSuccess(res, { message: 'Review deleted', data: null });
}

export async function adminList(req, res) {
  const { data, pagination } = await reviewService.adminListReviews(req.validatedQuery);
  sendSuccess(res, { data, meta: { pagination } });
}

export async function adminVisibility(req, res) {
  const review = await reviewService.setVisibility(req.validatedParams.id, req.body.isHidden);
  sendSuccess(res, { message: req.body.isHidden ? 'Review hidden' : 'Review visible', data: { review } });
}
