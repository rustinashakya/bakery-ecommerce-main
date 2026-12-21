import * as adminService from '../services/admin.service.js';
import * as categoryService from '../services/category.service.js';
import * as productService from '../services/product.service.js';
import { sendSuccess } from '../utils/response.js';

export async function stats(req, res) {
  sendSuccess(res, { data: await adminService.getStats(req.validatedQuery.range) });
}

export async function products(req, res) {
  const { data, pagination } = await productService.adminListProducts(req.validatedQuery);
  sendSuccess(res, { data, meta: { pagination } });
}

export async function categories(req, res) {
  sendSuccess(res, { data: await categoryService.listCategories({ admin: true }) });
}

export async function orders(req, res) {
  const { data, meta } = await adminService.listOrders(req.validatedQuery);
  sendSuccess(res, { data, meta });
}

export async function customers(req, res) {
  const { data, pagination } = await adminService.listCustomers(req.validatedQuery);
  sendSuccess(res, { data, meta: { pagination } });
}

export async function customer(req, res) {
  sendSuccess(res, { data: await adminService.getCustomer(req.validatedParams.id) });
}
