// Code constants (SPEC §17.1 CONST/ENUM). Business policy values (fees, tax, slots, cities, …)
// live in StoreSettings — see config/settingsDefaults.js and services/settings.service.js.
export const INSCRIPTION_HARD_MAX = 120;
export const CURRENCY = 'NPR';
export const TIME_ZONE = 'Asia/Kathmandu';
export const TZ_OFFSET_MINUTES = 345; // +05:45, no DST
export const MAX_LINE_QTY = 20;
export const MAX_CART_LINES = 30;
export const ORDER_NOTES_MAX = 300;
export const PASSWORD_RESET_TTL_MIN = 30;
export const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_VERIFY_RESEND_GAP_MS = 60 * 1000;
export const MAX_PRODUCT_IMAGES = 8;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
export const CLOUDINARY_FOLDER = 'bakery-products';
export const CLOUDINARY_CATEGORY_FOLDER = 'bakery-products/categories';
export const MAX_ADDRESSES = 5;
export const MAX_WISHLIST = 100;
export const EXPIRY_JOB_INTERVAL_MS = 5 * 60 * 1000;
export const AUTO_EXPIRE_REASON = 'Payment not completed';

// Canonical enums — SPEC §3.1
export const ROLES = ['customer', 'admin'];
export const ORDER_STATUSES = ['Pending', 'Confirmed', 'Baking', 'Out for Delivery', 'Ready for Pickup', 'Delivered', 'Cancelled'];
export const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refund Due', 'Refunded'];
export const PAYMENT_METHODS = ['eSewa', 'Khalti', 'Stripe', 'COD'];
/** Online gateways: payment window, verify-before-stock, switch-to-COD, Refund Due on late payment. */
export const ONLINE_PAYMENT_METHODS = ['eSewa', 'Khalti', 'Stripe'];
export const isOnlineMethod = (m) => ONLINE_PAYMENT_METHODS.includes(m);
export const FULFILLMENT_TYPES = ['delivery', 'pickup'];
export const DIETARY_TAGS = ['Eggless', 'Vegan', 'Gluten-Free', 'Sugar-Free'];
export const ALLERGENS = ['Gluten', 'Dairy', 'Eggs', 'Nuts', 'Peanuts', 'Soy', 'Sesame'];
export const COUPON_TYPES = ['percentage', 'flat'];
export const PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'top_rated', 'best_selling'];

