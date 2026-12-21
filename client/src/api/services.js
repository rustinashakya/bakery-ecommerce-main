// Every call mirrors docs/API_CONTRACT.md exactly (paths relative to VITE_API_URL = .../api).
// Each function resolves to the response envelope `{ success, message?, data, meta? }`.
import api, { unwrap } from './client';

const csv = (v) => (Array.isArray(v) ? v.filter(Boolean).join(',') : v);
// Long-running multipart uploads get two minutes instead of the default timeout.
const UPLOAD_TIMEOUT_MS = 2 * 60 * 1000;

const clean = (params = {}) => {
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    const val = csv(v);
    if (val !== undefined && val !== null && val !== '' && val !== false) out[k] = val;
  }
  return out;
};

// §3A Store settings (public storefront config)
export const settingsApi = {
  get: () => unwrap(api.get('/settings')),
};

// §4 Auth & profile
export const authApi = {
  register: (body) => unwrap(api.post('/auth/register', body)),
  login: (body) => unwrap(api.post('/auth/login', body)),
  logout: () => unwrap(api.post('/auth/logout')),
  me: () => unwrap(api.get('/auth/me')),
  updateMe: (body) => unwrap(api.patch('/auth/me', body)),
  changePassword: (body) => unwrap(api.patch('/auth/me/password', body)),
  forgotPassword: (email) => unwrap(api.post('/auth/forgot-password', { email })),
  resetPassword: (token, password) => unwrap(api.post(`/auth/reset-password/${encodeURIComponent(token)}`, { password })),
  verifyEmail: (token) => unwrap(api.post(`/auth/verify-email/${encodeURIComponent(token)}`)),
  resendVerification: () => unwrap(api.post('/auth/resend-verification')),
  addresses: () => unwrap(api.get('/auth/addresses')),
  addAddress: (body) => unwrap(api.post('/auth/addresses', body)),
  updateAddress: (id, body) => unwrap(api.patch(`/auth/addresses/${id}`, body)),
  deleteAddress: (id) => unwrap(api.delete(`/auth/addresses/${id}`)),
};

// §5 Products
export const productsApi = {
  list: (params, config) => unwrap(api.get('/products', { params: clean(params), ...config })),
  get: (idOrSlug) => unwrap(api.get(`/products/${encodeURIComponent(idOrSlug)}`)),
  create: (body) => unwrap(api.post('/products', body)),
  update: (id, body) => unwrap(api.patch(`/products/${id}`, body)),
  /** v1.2 §5.5: archives when the product is in past orders (`data.archived: true`), else hard-deletes. */
  remove: (id) => unwrap(api.delete(`/products/${id}`)),
  restore: (id) => unwrap(api.patch(`/products/${id}/restore`)),
  uploadImages: (id, files, alt, onUploadProgress) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('images', f));
    if (alt) fd.append('alt', alt);
    return unwrap(api.post(`/products/${id}/images`, fd, { onUploadProgress, timeout: UPLOAD_TIMEOUT_MS }));
  },
  deleteImage: (id, imageId) => unwrap(api.delete(`/products/${id}/images/${imageId}`)),
  reorderImages: (id, imageIds) => unwrap(api.patch(`/products/${id}/images/order`, { imageIds })),
  setStock: (id, stock) => unwrap(api.patch(`/products/${id}/stock`, { stock })),
  setToggles: (id, toggles) => unwrap(api.patch(`/products/${id}/toggles`, toggles)),
};

// §6 Categories
export const categoriesApi = {
  list: () => unwrap(api.get('/categories')),
  get: (idOrSlug) => unwrap(api.get(`/categories/${encodeURIComponent(idOrSlug)}`)),
  create: (body) => unwrap(api.post('/categories', body)),
  update: (id, body) => unwrap(api.patch(`/categories/${id}`, body)),
  setImage: (id, file) => {
    const fd = new FormData();
    fd.append('image', file);
    return unwrap(api.put(`/categories/${id}/image`, fd, { timeout: UPLOAD_TIMEOUT_MS }));
  },
  remove: (id) => unwrap(api.delete(`/categories/${id}`)),
};

// §7 Cart
export const cartApi = {
  get: (fulfillmentType = 'delivery') => unwrap(api.get('/cart', { params: { fulfillmentType } })),
  addItem: (line) => unwrap(api.post('/cart/items', line)),
  updateItem: (itemId, quantity) => unwrap(api.patch(`/cart/items/${itemId}`, { quantity })),
  removeItem: (itemId) => unwrap(api.delete(`/cart/items/${itemId}`)),
  clear: () => unwrap(api.delete('/cart')),
  applyCoupon: (code) => unwrap(api.post('/cart/coupon', { code })),
  removeCoupon: () => unwrap(api.delete('/cart/coupon')),
  merge: (items) => unwrap(api.post('/cart/merge', { items })),
  quote: (body) => unwrap(api.post('/cart/quote', body)),
};

// §8 Wishlist
export const wishlistApi = {
  list: () => unwrap(api.get('/wishlist')),
  add: (productId) => unwrap(api.post(`/wishlist/${productId}`)),
  remove: (productId) => unwrap(api.delete(`/wishlist/${productId}`)),
};

// §9 Coupons
export const couponsApi = {
  validate: (code, subtotal) => unwrap(api.post('/coupons/validate', subtotal === undefined ? { code } : { code, subtotal })),
  list: (params) => unwrap(api.get('/coupons', { params: clean(params) })),
  create: (body) => unwrap(api.post('/coupons', body)),
  update: (id, body) => unwrap(api.patch(`/coupons/${id}`, body)),
  remove: (id) => unwrap(api.delete(`/coupons/${id}`)),
};

// §10 Orders
export const ordersApi = {
  slots: (fulfillmentType, params = {}) => unwrap(api.get('/orders/slots', { params: clean({ fulfillmentType, ...params }) })),
  place: (body) => unwrap(api.post('/orders', body)),
  mine: (params) => unwrap(api.get('/orders/my', { params: clean(params) })),
  get: (id) => unwrap(api.get(`/orders/${id}`)),
  cancel: (id, reason) => unwrap(api.patch(`/orders/${id}/cancel`, reason ? { reason } : {})),
  reorder: (id) => unwrap(api.post(`/orders/${id}/reorder`)),
  switchToCod: (id) => unwrap(api.post(`/orders/${id}/switch-to-cod`, {})),
};

// §11 Reviews
export const reviewsApi = {
  forProduct: (productId, params) => unwrap(api.get(`/reviews/product/${productId}`, { params: clean(params) })),
  eligibility: (productId) => unwrap(api.get(`/reviews/eligibility/${productId}`)),
  create: (body) => unwrap(api.post('/reviews', body)),
  update: (id, body) => unwrap(api.patch(`/reviews/${id}`, body)),
  remove: (id) => unwrap(api.delete(`/reviews/${id}`)),
};

// §12 Payments — eSewa ePay v2
export const esewaApi = {
  initiate: (orderId) => unwrap(api.post('/payments/esewa/initiate', { orderId })),
  verify: (data) => unwrap(api.post('/payments/esewa/verify', { data })),
  failure: (orderId) => unwrap(api.post('/payments/esewa/failure', { orderId })),
  status: (orderId) => unwrap(api.post(`/payments/esewa/status/${orderId}`)),
  gatewayStatus: (refresh = false) => unwrap(api.get('/payments/esewa/gateway-status', { params: refresh ? { refresh: 'true' } : {} })),
};

// v1.3 Payments — Khalti KPG-2 (Web Checkout)
export const khaltiApi = {
  initiate: (orderId) => unwrap(api.post('/payments/khalti/initiate', { orderId })),
  /** No auth required — the server's lookup with its secret is the proof. Resolves with the full axios response (status 200 or 202). */
  verify: (pidx) => api.post('/payments/khalti/verify', { pidx }).then((r) => ({ status: r.status, ...r.data })),
};

// Payments — Stripe Checkout (hosted page)
export const stripeApi = {
  initiate: (orderId) => unwrap(api.post('/payments/stripe/initiate', { orderId })),
  /** No auth required — the server asks Stripe about the session. */
  verify: (sessionId) => unwrap(api.post('/payments/stripe/verify', { sessionId })),
};

// §13 Admin
export const adminApi = {
  stats: (range = '7d') => unwrap(api.get('/admin/stats', { params: { range } })),
  products: (params) => unwrap(api.get('/admin/products', { params: clean(params) })),
  categories: () => unwrap(api.get('/admin/categories')),
  orders: (params) => unwrap(api.get('/admin/orders', { params: clean(params) })),
  setOrderStatus: (id, status, note) => unwrap(api.patch(`/admin/orders/${id}/status`, note ? { status, note } : { status })),
  markPaid: (id) => unwrap(api.patch(`/admin/orders/${id}/mark-paid`)),
  markRefunded: (id, note) => unwrap(api.patch(`/admin/orders/${id}/mark-refunded`, note ? { note } : {})),
  customers: (params) => unwrap(api.get('/admin/customers', { params: clean(params) })),
  customer: (id) => unwrap(api.get(`/admin/customers/${id}`)),
  reviews: (params) => unwrap(api.get('/admin/reviews', { params: clean(params) })),
  setReviewVisibility: (id, isHidden) => unwrap(api.patch(`/admin/reviews/${id}/visibility`, { isHidden })),
  deleteReview: (id) => unwrap(api.delete(`/admin/reviews/${id}`)),
  getSettings: () => unwrap(api.get('/admin/settings')),
  putSettings: (body) => unwrap(api.put('/admin/settings', body)),
};
