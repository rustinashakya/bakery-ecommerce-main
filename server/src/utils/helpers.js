export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const slugify = (s) =>
  String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';

export const isObjectId = (s) => typeof s === 'string' && /^[a-f\d]{24}$/i.test(s);

export const formatNPR = (n) => `Rs. ${new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))}`;

export const idStr = (v) => (v && v._id ? String(v._id) : v == null ? v : String(v));

/** Run a promise without awaiting; log failures (used for emails). */
export const fireAndForget = (promise, label = 'background task') => {
  Promise.resolve(promise).catch((err) => {
    // eslint-disable-next-line no-console
    if (process.env.NODE_ENV !== 'test') console.error(`[${label}] failed:`, err?.message || err);
  });
};
