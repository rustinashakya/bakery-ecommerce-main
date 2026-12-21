/** Human-readable option summary for a cart/order line: "1kg · Dark Chocolate · Vanilla sponge". */
export function lineOptions(item) {
  return [item.variantLabel, item.flavor, item.sponge && `${item.sponge} sponge`, item.frosting && `${item.frosting} frosting`].filter(Boolean);
}

const REASON_TEXT = {
  PRODUCT_UNAVAILABLE: 'is no longer available',
  VARIANT_UNAVAILABLE: 'size option is no longer available',
  INVALID_OPTION: 'had an option that is no longer offered',
  INSCRIPTION_NOT_ALLOWED: 'no longer accepts an inscription',
  CART_LINE_LIMIT: 'could not fit — cart line limit reached',
  OUT_OF_STOCK: 'is sold out today',
};

/** Message for skipped/removed cart lines (contract §7.8 / §7.9 / §10.6 reasons). */
export function describeSkip(s) {
  return `${s.name || 'An item'} ${REASON_TEXT[s.reason] || 'could not be added'}`;
}
