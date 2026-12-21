import { isAdmin } from '../middleware/auth.js';
import * as productService from '../services/product.service.js';
import { sendSuccess } from '../utils/response.js';

export async function list(req, res) {
  const { data, meta } = await productService.listProducts(req.validatedQuery);
  sendSuccess(res, { data, meta });
}

export async function getOne(req, res) {
  const data = await productService.getProduct(req.validatedParams.idOrSlug, { admin: isAdmin(req) });
  sendSuccess(res, { data });
}

export async function create(req, res) {
  const product = await productService.createProduct(req.body);
  sendSuccess(res, { status: 201, message: 'Product created', data: { product } });
}

export async function update(req, res) {
  const product = await productService.updateProduct(req.validatedParams.id, req.body);
  sendSuccess(res, { message: 'Product updated', data: { product } });
}

export async function remove(req, res) {
  const result = await productService.deleteProduct(req.validatedParams.id);
  sendSuccess(res, {
    message: result.archived ? 'Product archived (it appears in past orders)' : 'Product deleted',
    data: result,
  });
}

export async function restore(req, res) {
  const product = await productService.restoreProduct(req.validatedParams.id);
  sendSuccess(res, { message: 'Product restored (inactive)', data: { product } });
}

export async function uploadImages(req, res) {
  const { product, count } = await productService.addImages(req.validatedParams.id, req.files, req.body?.alt);
  sendSuccess(res, { status: 201, message: `${count} image(s) uploaded`, data: { product } });
}

export async function removeImage(req, res) {
  const product = await productService.removeImage(req.validatedParams.id, req.validatedParams.imageId);
  sendSuccess(res, { message: 'Image removed', data: { product } });
}

export async function reorderImages(req, res) {
  const product = await productService.reorderImages(req.validatedParams.id, req.body.imageIds);
  sendSuccess(res, { message: 'Images reordered', data: { product } });
}

export async function setStock(req, res) {
  const product = await productService.setStock(req.validatedParams.id, req.body.stock);
  sendSuccess(res, { message: 'Stock updated', data: { product } });
}

export async function setToggles(req, res) {
  const product = await productService.setToggles(req.validatedParams.id, req.body);
  sendSuccess(res, { message: 'Product updated', data: { product } });
}
