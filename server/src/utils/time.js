import { TZ_OFFSET_MINUTES } from '../config/business.js';

const OFFSET_MS = TZ_OFFSET_MINUTES * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Kathmandu local date string (YYYY-MM-DD) for an instant. */
export const toNptDate = (at = new Date()) => new Date(new Date(at).getTime() + OFFSET_MS).toISOString().slice(0, 10);

export const todayNpt = (now = new Date()) => toNptDate(now);

export const isRealDate = (s) => {
  const m = DATE_RE.exec(s || '');
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

export const addDays = (dateStr, n) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** UTC instant of Kathmandu local midnight starting dateStr. */
export const nptDayStart = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - OFFSET_MS);
};

/** UTC instant of a slot start, e.g. ("2026-12-17", "16:00-18:00"). */
export const slotStart = (dateStr, timeSlot) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeSlot.split('-')[0].split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MS);
};

/** YYMMDD in Kathmandu time (order numbers). */
export const yymmddNpt = (at = new Date()) => toNptDate(at).slice(2).replace(/-/g, '');
