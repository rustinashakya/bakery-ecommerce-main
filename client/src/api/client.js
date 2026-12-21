import axios from 'axios';

/** Normalised error thrown by every API call (contract §1.4 error envelope). */
export class ApiError extends Error {
  constructor({ status = 0, code = 'NETWORK_ERROR', message = 'Something went wrong', details = [], extra = {} } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.extra = extra || {}; // any other fields of the error/body (e.g. Khalti verify `khaltiStatus`, `canPay`, `orderId`)
  }

  /** Reads a field from `extra`, the response `data`, or the first `details` entry. */
  field(name) {
    if (this.extra?.[name] !== undefined) return this.extra[name];
    if (this.extra?.data?.[name] !== undefined) return this.extra.data[name];
    return this.details.find((d) => d && d[name] !== undefined)?.[name];
  }
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api', // set VITE_API_URL in client/.env (see .env.example)
  withCredentials: true, // auth is the HTTP-only `token` cookie — never a header / localStorage
  timeout: 30000,
});

let unauthorizedHandler = null;
/** AuthContext registers a callback so a 401 on a protected call drops the stale session. */
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

// These endpoints legitimately return 401 without meaning "session expired".
const SILENT_401 = ['/auth/me', '/auth/login', '/auth/register', '/auth/me/password'];

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isCancel(error)) return Promise.reject(error);
    const res = error.response;
    if (!res) {
      return Promise.reject(
        new ApiError({
          status: 0,
          code: error.code === 'ECONNABORTED' ? 'TIMEOUT' : 'NETWORK_ERROR',
          message: "We couldn't reach the bakery server. Please check your connection and try again.",
        }),
      );
    }
    const body = res.data && typeof res.data === 'object' ? res.data : {};
    const err = body.error || {};
    const apiError = new ApiError({
      status: res.status,
      code: err.code || (res.status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR'),
      message:
        err.message ||
        (res.status === 429 ? 'Too many requests — please wait a moment and try again.' : 'Something went wrong. Please try again.'),
      details: err.details,
      extra: { ...err, data: body.data },
    });
    const url = error.config?.url || '';
    if (
      res.status === 401 &&
      (apiError.code === 'UNAUTHORIZED' || apiError.code === 'TOKEN_INVALID') &&
      !SILENT_401.some((p) => url === p) &&
      unauthorizedHandler
    ) {
      unauthorizedHandler(apiError);
    }
    return Promise.reject(apiError);
  },
);

/** Unwraps axios → the contract's `{ success, message, data, meta }` envelope. */
export const unwrap = (promise) => promise.then((r) => r.data);

/** Field-level messages from a VALIDATION_ERROR, keyed by dotted path. */
export function fieldErrors(error) {
  const out = {};
  for (const d of error?.details || []) {
    if (d?.field && !out[d.field]) out[d.field] = d.message;
  }
  return out;
}

export default api;
