import * as settingsService from '../services/settings.service.js';
import { sendSuccess } from '../utils/response.js';

export async function getPublic(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { data: await settingsService.getPublicSettings() });
}

export async function getAdmin(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { data: await settingsService.getAdminSettings() });
}

export async function update(req, res) {
  res.set('Cache-Control', 'no-store');
  const data = await settingsService.updateSettings(req.body, req.user._id);
  sendSuccess(res, { message: 'Store settings saved', data });
}
