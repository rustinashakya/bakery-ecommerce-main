import { isAdmin } from '../middleware/auth.js';
import * as categoryService from '../services/category.service.js';
import { sendSuccess } from '../utils/response.js';

export async function list(req, res) {
  sendSuccess(res, { data: await categoryService.listCategories() });
}

export async function getOne(req, res) {
  const category = await categoryService.getCategory(req.validatedParams.idOrSlug, { admin: isAdmin(req) });
  sendSuccess(res, { data: { category } });
}

export async function create(req, res) {
  const category = await categoryService.createCategory(req.body);
  sendSuccess(res, { status: 201, message: 'Category created', data: { category } });
}

export async function update(req, res) {
  const category = await categoryService.updateCategory(req.validatedParams.id, req.body);
  sendSuccess(res, { message: 'Category updated', data: { category } });
}

export async function setImage(req, res) {
  const category = await categoryService.setCategoryImage(req.validatedParams.id, req.file);
  sendSuccess(res, { message: 'Category image updated', data: { category } });
}

export async function remove(req, res) {
  await categoryService.deleteCategory(req.validatedParams.id);
  sendSuccess(res, { message: 'Category deleted', data: null });
}
