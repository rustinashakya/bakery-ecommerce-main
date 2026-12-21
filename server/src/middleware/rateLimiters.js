import { rateLimit } from 'express-rate-limit';

const FIFTEEN_MIN = 15 * 60 * 1000;

/** Skipped when NODE_ENV=test unless RATE_LIMIT_IN_TEST=true (read per request so tests can toggle). */
export const shouldSkipRateLimit = () =>
  process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_IN_TEST !== 'true';

export function createRateLimiter({ windowMs = FIFTEEN_MIN, max = 300, message } = {}) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-6',
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: message || 'Too many requests, please try again later.' },
      }),
  });
}

export const globalLimiter = createRateLimiter({ windowMs: FIFTEEN_MIN, max: 300 });
export const authLimiter = createRateLimiter({
  windowMs: FIFTEEN_MIN,
  max: 10,
  message: 'Too many attempts, please try again in 15 minutes.',
});
