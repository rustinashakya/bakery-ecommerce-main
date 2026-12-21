// Contract vocabulary only (SPEC §17.2 "client rule"): enums, sort labels, status transitions, regex rules and
// the time zone. Every business number and storefront copy (fees, VAT, thresholds, cities, slots, limits,
// pickup address, store name…) comes from `GET /api/settings` via SettingsContext — never from here.
export const CURRENCY = 'NPR';
export const TIME_ZONE = 'Asia/Kathmandu';

// Client form hints mirroring server schema lengths (validation, not business policy — SPEC §17.1 last rows).
export const FIELD_LIMITS = {
  productDescription: 2e3,
  categoryDescription: 5e2,
};

export const ORDER_STATUSES = ['Pending', 'Confirmed', 'Baking', 'Out for Delivery', 'Ready for Pickup', 'Delivered', 'Cancelled'];
export const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refund Due', 'Refunded'];
export const PAYMENT_METHODS = ['Stripe', 'eSewa', 'Khalti', 'COD'];
export const ONLINE_PAYMENT_METHODS = ['Stripe', 'eSewa', 'Khalti'];
export const CANCELLABLE_STATUS_OPTIONS = ['Pending', 'Confirmed'];
export const DIETARY_TAGS = ['Eggless', 'Vegan', 'Gluten-Free', 'Sugar-Free'];
export const ALLERGENS = ['Gluten', 'Dairy', 'Eggs', 'Nuts', 'Peanuts', 'Soy', 'Sesame'];
export const PRODUCT_SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'top_rated', label: 'Top rated' },
  { value: 'best_selling', label: 'Best selling' },
];

// SPEC §9 — used only to offer sensible choices in the admin UI; the server validates.
export function allowedNextStatuses(order) {
  if (!order) return [];
  const isPickup = order.fulfillment?.type === 'pickup';
  switch (order.status) {
    case 'Pending':
      return ['Confirmed', 'Cancelled'];
    case 'Confirmed':
      return ['Baking', 'Cancelled'];
    case 'Baking':
      return [isPickup ? 'Ready for Pickup' : 'Out for Delivery', 'Cancelled'];
    case 'Out for Delivery':
    case 'Ready for Pickup':
      return ['Delivered'];
    default:
      return [];
  }
}

export const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;
export const PHONE_RULE = /^(\+977)?9[78]\d{8}$/;
