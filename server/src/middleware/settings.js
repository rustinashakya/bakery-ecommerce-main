import { getSettings } from '../services/settings.service.js';

/** Loads the (cached) store settings once per /api request → req.settings (SPEC §17.2). */
export async function attachSettings(req, res, next) {
  try {
    req.settings = await getSettings();
    next();
  } catch (err) {
    next(err);
  }
}

export default attachSettings;
