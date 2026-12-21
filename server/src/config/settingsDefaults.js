// StoreSettings defaults — SPEC §17.2. Single place for defaults: imported by the schema,
// the seed and the tests. Values equal the v1.1 behaviour.
export const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

export const SETTINGS_KEY = 'default';

export const settingsDefaults = Object.freeze({
  // Delivery & pricing
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFee: 150,
  freeDeliveryThreshold: 2000,
  minDeliveryOrder: 500,
  taxRate: 0.13,
  pricesIncludeTax: false,
  serviceableCities: ['Kathmandu', 'Lalitpur', 'Bhaktapur'],
  esewaEnabled: true,
  khaltiEnabled: true,
  stripeEnabled: true,
  codEnabled: true,

  // Scheduling & slots
  defaultLeadTimeHours: 0,
  minPrepHours: 2,
  bookingWindowDays: 14,
  deliverySlots: ['10:00-12:00', '12:00-14:00', '14:00-16:00', '16:00-18:00', '18:00-20:00'],
  pickupSlots: ['08:00-10:00', '10:00-12:00', '12:00-14:00', '14:00-16:00', '16:00-18:00', '18:00-20:00'],
  slotCapacity: 10,

  // Store info & contact
  storeName: 'Artisan Bakery',
  pickupAddress: 'Artisan Bakery, Jhamsikhel Road, Lalitpur',
  storeHoursText: 'Open daily · 8:00 AM – 8:00 PM',
  contact: { phone: '', email: '', whatsapp: '' },
  social: { instagram: '', facebook: '', tiktok: '' },

  // Announcements
  announcement: { enabled: false, text: '', linkUrl: '', linkLabel: '' },
  // From client Home.jsx; the client renders the coupon chip ("Use code [CODE] at checkout.") itself.
  seasonalBanner: {
    enabled: true,
    eyebrow: 'Limited season',
    title: 'Winter specials are here',
    body: 'Spiced stollen, plum cake and festive cookie boxes — baked only while the season lasts. New here?',
    couponCode: 'WELCOME10',
    ctaLabel: 'Shop seasonal',
    ctaUrl: '/shop?category=seasonal-specials',
  },

  // Operations
  lowStockThreshold: 5,
  inscriptionMaxLength: 60,
  customerCancellableStatuses: ['Pending'],
  // v1.3: applies to every online method (eSewa, Khalti and Stripe); was esewaPaymentWindowMinutes
  onlinePaymentWindowMinutes: 30,
});

/** Deep-cloned plain defaults (safe to mutate). */
export const cloneSettingsDefaults = () => JSON.parse(JSON.stringify(settingsDefaults));

export default settingsDefaults;
