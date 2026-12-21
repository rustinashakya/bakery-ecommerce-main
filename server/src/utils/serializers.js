import { ONLINE_PAYMENT_METHODS } from '../config/business.js';
import { peekSettings } from '../services/settings.service.js';

// Settings-dependent fields read `opts.settings` or the per-request cached settings (SPEC §17.2).
const cfg = (opts) => opts?.settings || peekSettings();

const plain = (d) => (d && typeof d.toObject === 'function' ? d.toObject({ virtuals: false, versionKey: false }) : d);
const sid = (v) => (v == null ? v : v._id ? String(v._id) : String(v));

const serializeCategoryRef = (c) =>
  c && typeof c === 'object' && c._id && c.name !== undefined
    ? { _id: String(c._id), name: c.name, slug: c.slug }
    : sid(c);

const leadTimeLabel = (h) => (h > 0 ? `Requires ${h}h advance notice` : 'Available same day');

/** ProductCard — API_CONTRACT §2.4 */
export function serializeProductCard(doc, opts) {
  const p = plain(doc);
  return {
    _id: String(p._id),
    name: p.name,
    slug: p.slug,
    category: serializeCategoryRef(p.category),
    primaryImage: p.images?.[0]?.url ?? null,
    minPrice: p.minPrice,
    variants: (p.variants || []).map((v) => ({
      _id: String(v._id),
      label: v.label,
      ...(v.weightGrams != null ? { weightGrams: v.weightGrams } : {}),
      price: v.price,
    })),
    dietaryTags: p.dietaryTags || [],
    ratingAverage: p.ratingAverage ?? 0,
    ratingCount: p.ratingCount ?? 0,
    stock: p.stock,
    inStock: p.stock > 0,
    isLowStock: p.stock <= cfg(opts).lowStockThreshold,
    leadTimeHours: p.leadTimeHours,
    leadTimeLabel: leadTimeLabel(p.leadTimeHours),
    isFeatured: !!p.isFeatured,
    isSeasonal: !!p.isSeasonal,
    soldCount: p.soldCount ?? 0,
    createdAt: p.createdAt,
  };
}

/** Product detail — API_CONTRACT §2.5 */
export function serializeProduct(doc, opts) {
  const p = plain(doc);
  return {
    ...serializeProductCard(p, opts),
    description: p.description,
    images: (p.images || []).map((i) => ({ _id: String(i._id), url: i.url, publicId: i.publicId || '', alt: i.alt || '' })),
    flavors: p.flavors || [],
    sponges: p.sponges || [],
    frostings: p.frostings || [],
    allowsInscription: !!p.allowsInscription,
    allergens: p.allergens || [],
    ingredients: p.ingredients || [],
    tags: p.tags || [],
    shelfLifeDays: p.shelfLifeDays,
    isActive: !!p.isActive,
    isArchived: !!p.isArchived,
    archivedAt: p.archivedAt ?? null,
    updatedAt: p.updatedAt,
  };
}

export function serializeCategory(doc, productCount = 0) {
  const c = plain(doc);
  return {
    _id: String(c._id),
    name: c.name,
    slug: c.slug,
    description: c.description || '',
    image: { url: c.image?.url || '', publicId: c.image?.publicId || '' },
    isActive: !!c.isActive,
    sortOrder: c.sortOrder ?? 0,
    productCount,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** Public user shape — API_CONTRACT §2.1 */
export function serializeUser(doc, { includeWishlist = true, settings } = {}) {
  const u = plain(doc);
  const out = {
    _id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    phone: u.phone ?? null,
    isEmailVerified: Boolean(u.isEmailVerified),
    addresses: (u.addresses || []).map((a) => serializeAddress(a, { settings })),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
  if (includeWishlist) out.wishlist = (u.wishlist || []).map(String);
  return out;
}

export function isCityServiceable(city, settings) {
  const c = String(city || '').trim().toLowerCase();
  return (settings.serviceableCities || []).some((x) => x.toLowerCase() === c);
}

export function serializeAddress(a, opts) {
  return {
    _id: String(a._id),
    label: a.label ?? 'Home',
    fullName: a.fullName,
    phone: a.phone,
    street: a.street,
    area: a.area,
    city: a.city,
    landmark: a.landmark ?? '',
    isDefault: !!a.isDefault,
    serviceable: isCityServiceable(a.city, cfg(opts)),
  };
}

export function serializeCouponPublic(c) {
  if (!c) return null;
  return { code: c.code, type: c.type, value: c.value, description: c.description || '' };
}

export function serializeCoupon(doc) {
  const c = plain(doc);
  const now = new Date();
  return {
    _id: String(c._id),
    code: c.code,
    description: c.description || '',
    type: c.type,
    value: c.value,
    maxDiscount: c.maxDiscount ?? null,
    minOrderValue: c.minOrderValue ?? 0,
    startsAt: c.startsAt,
    expiresAt: c.expiresAt,
    maxUses: c.maxUses ?? null,
    usedCount: c.usedCount ?? 0,
    isActive: !!c.isActive,
    isExpired: new Date(c.expiresAt) <= now,
    isExhausted: c.maxUses != null && c.usedCount >= c.maxUses,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

const publicName = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'Customer';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
};

/** Review — §2.9. admin=true exposes full name & email. */
export function serializeReview(doc, { admin = false } = {}) {
  const r = plain(doc);
  const u = r.user && typeof r.user === 'object' && r.user._id ? r.user : null;
  const user = u
    ? admin
      ? { _id: String(u._id), name: u.name, email: u.email }
      : { _id: String(u._id), name: publicName(u.name) }
    : { _id: sid(r.user), name: 'Customer' };
  let product = sid(r.product);
  if (admin && r.product && typeof r.product === 'object' && r.product.name !== undefined) {
    product = {
      _id: String(r.product._id),
      name: r.product.name,
      slug: r.product.slug,
      primaryImage: r.product.images?.[0]?.url ?? null,
    };
  }
  return {
    _id: String(r._id),
    product,
    user,
    rating: r.rating,
    title: r.title || '',
    comment: r.comment,
    isVerifiedPurchase: r.isVerifiedPurchase !== false,
    isHidden: !!r.isHidden,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

const canPay = (o, now = new Date()) =>
  ONLINE_PAYMENT_METHODS.includes(o.paymentMethod) && !o.isPaid && o.status === 'Pending' && !!o.expiresAt && new Date(o.expiresAt) > now;

/** Order detail — §2.8. Admin-only fields omitted for customers. */
export function serializeOrder(doc, { admin = false, settings } = {}) {
  const o = plain(doc);
  const s = cfg({ settings });
  const addr = o.fulfillment?.address;
  const out = {
    _id: String(o._id),
    orderNumber: o.orderNumber,
    user: sid(o.user),
    customer: { name: o.customer?.name || '', email: o.customer?.email || '', phone: o.customer?.phone || '' },
    items: (o.items || []).map((i) => ({
      _id: String(i._id),
      product: sid(i.product),
      name: i.name,
      slug: i.slug,
      image: i.image || '',
      variantId: sid(i.variantId),
      variantLabel: i.variantLabel,
      flavor: i.flavor || '',
      sponge: i.sponge || '',
      frosting: i.frosting || '',
      inscription: i.inscription || '',
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
      leadTimeHours: i.leadTimeHours ?? 0,
      dietaryTags: i.dietaryTags || [],
      allergens: i.allergens || [],
    })),
    hasInscription: !!o.hasInscription,
    fulfillment: {
      type: o.fulfillment?.type,
      scheduledDate: o.fulfillment?.scheduledDate,
      timeSlot: o.fulfillment?.timeSlot,
      ...(o.fulfillment?.type === 'delivery' && addr
        ? {
            address: {
              label: addr.label || '',
              fullName: addr.fullName,
              phone: addr.phone,
              street: addr.street,
              area: addr.area,
              city: addr.city,
              landmark: addr.landmark || '',
            },
          }
        : {}),
      ...(o.fulfillment?.type === 'pickup' ? { pickupLocation: o.fulfillment?.pickupLocation ?? null } : {}),
    },
    pricing: {
      subtotal: o.pricing?.subtotal,
      couponCode: o.pricing?.couponCode ?? null,
      discount: o.pricing?.discount ?? 0,
      taxableAmount: o.pricing?.taxableAmount ?? (o.pricing?.subtotal ?? 0) - (o.pricing?.discount ?? 0),
      taxRate: o.pricing?.taxRate,
      pricesIncludeTax: !!o.pricing?.pricesIncludeTax,
      tax: o.pricing?.tax,
      deliveryFee: o.pricing?.deliveryFee,
      total: o.pricing?.total,
    },
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    isPaid: !!o.isPaid,
    paidAt: o.paidAt ?? null,
    refundedAt: o.refundedAt ?? null,
    esewa: {
      transactionUuid: o.esewa?.transactionUuid ?? null,
      transactionCode: o.esewa?.transactionCode ?? null,
      refId: o.esewa?.refId ?? null,
      verifiedAt: o.esewa?.verifiedAt ?? null,
    },
    // v1.3 Khalti (payment URL history is not exposed)
    khalti: {
      pidx: o.khalti?.pidx ?? null,
      transactionId: o.khalti?.transactionId ?? null,
      mobile: o.khalti?.mobile ?? null,
      lookupStatus: o.khalti?.lookupStatus ?? null,
    },
    // Stripe (the checkout URL is not exposed)
    stripe: {
      sessionId: o.stripe?.sessionId ?? null,
      paymentIntentId: o.stripe?.paymentIntentId ?? null,
      status: o.stripe?.status ?? null,
    },
    expiresAt: o.expiresAt ?? null,
    status: o.status,
    statusHistory: (o.statusHistory || []).map((h) => ({
      status: h.status,
      at: h.at,
      ...(admin ? { by: sid(h.by) ?? null } : {}),
      byRole: h.byRole,
      note: h.note || '',
    })),
    notes: o.notes || '',
    stockShortfall: !!o.stockShortfall,
    deliveredAt: o.deliveredAt ?? null,
    cancelledAt: o.cancelledAt ?? null,
    cancelReason: o.cancelReason || '',
    canCancel: (s.customerCancellableStatuses || []).includes(o.status),
    canPay: canPay(o),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
  if (admin) {
    out.esewa.attempts = (o.esewa?.attempts || []).map((a) => ({ transactionUuid: a.transactionUuid, createdAt: a.createdAt }));
    out.khalti.attempts = (o.khalti?.attempts || []).map((a) => ({ pidx: a.pidx, purchaseOrderId: a.purchaseOrderId, createdAt: a.createdAt }));
    out.khalti.verifiedAt = o.khalti?.verifiedAt ?? null;
    out.stripe.attempts = (o.stripe?.attempts || []).map((a) => ({ sessionId: a.sessionId, attemptId: a.attemptId, createdAt: a.createdAt }));
    out.stripe.verifiedAt = o.stripe?.verifiedAt ?? null;
    out.stockDecremented = !!o.stockDecremented;
    out.couponCounted = !!o.couponCounted;
    out.coupon = sid(o.coupon) ?? null;
  }
  return out;
}

/** OrderSummary — §2.7. withCustomer for admin lists; withInscriptions for admin orders list. */
export function serializeOrderSummary(doc, { withCustomer = false, withInscriptions = false } = {}) {
  const o = plain(doc);
  const out = {
    _id: String(o._id),
    orderNumber: o.orderNumber,
    createdAt: o.createdAt,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    isPaid: !!o.isPaid,
    fulfillment: { type: o.fulfillment?.type, scheduledDate: o.fulfillment?.scheduledDate, timeSlot: o.fulfillment?.timeSlot },
    itemCount: (o.items || []).reduce((s, i) => s + i.quantity, 0),
    previewImage: o.items?.[0]?.image || null,
    hasInscription: !!o.hasInscription,
    total: o.pricing?.total ?? 0,
  };
  if (withCustomer) out.customer = { name: o.customer?.name || '', email: o.customer?.email || '', phone: o.customer?.phone || '' };
  if (withInscriptions) out.inscriptions = (o.items || []).map((i) => i.inscription).filter(Boolean);
  return out;
}

/** Short order summary used by payment endpoints (§12.5). */
export const serializePaymentOrder = (doc) => {
  const o = plain(doc);
  return {
    _id: String(o._id),
    orderNumber: o.orderNumber,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    isPaid: !!o.isPaid,
    paidAt: o.paidAt ?? null,
    total: o.pricing?.total ?? 0,
  };
};
