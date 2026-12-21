# Artisan Bakery — REST API Contract (API_CONTRACT.md)

> Version 1.5 · 2026-12-22 (1.5: Stripe Checkout in test mode: `paymentMethod` adds `Stripe`, new §12B `/payments/stripe/initiate` + `/verify`, settings `stripeEnabled` / `stripeAvailable` / `stripeTestMode`, `order.stripe`; SPEC §20. 1.4: email verification at signup — new `POST /auth/verify-email/:token` and `POST /auth/resend-verification`, `isEmailVerified` on `User`, error `VERIFY_TOKEN_INVALID`; register sends a verification email instead of the welcome email; reset-password marks the email verified; settings carry `esewaAvailable` and the effective `esewaEnabled`; `ORDER_EMAILS_ENABLED` / `ESEWA_ENABLED` switches. 1.3: Khalti KPG-2: `paymentMethod` adds `Khalti`; §10.2 Khalti response; new §12A `/payments/khalti/initiate` + `/verify`; switch-to-COD for eSewa or Khalti; settings `khaltiEnabled` + `onlinePaymentWindowMinutes`; new error codes; business rules in SPEC §18. 1.1: review fixes and implementation notes folded in; 1.2: StoreSettings endpoints §3A/§13.13–13.14, eSewa gateway-status §12.9, switch-to-COD §10.7, product archive §5.5/§5.11, category delete §6.6, coupon whitespace §7.6/§9.1, pricing `pricesIncludeTax`, new error codes. Business rules: SPEC §17)
>
> **v1.2 rule:** every number shown in this contract that SPEC §17.1 marks SETTING (tax rate 13%, delivery fee 150, free-delivery threshold 2000, delivery minimum 500, slots, capacity 10, booking window 14, prep floor 2h, inscription max 60, eSewa window 30 min, low-stock 5, cities) is now the **default** of `StoreSettings` and is read at request time.
> **Single source of truth** between `/server` and `/client`. If code disagrees with this file, this file wins; changes start here.
> Business rules, schemas and constants referenced here are defined in [`SPEC.md`](./SPEC.md).

---

## Table of contents

1. Conventions (base URL, auth, envelope, errors, pagination, types)
2. Shared object shapes
3. Health
4. Auth & profile — `/api/auth`
5. Products — `/api/products`
6. Categories — `/api/categories`
7. Cart — `/api/cart` (incl. merge contract)
8. Wishlist — `/api/wishlist`
9. Coupons — `/api/coupons`
10. Orders — `/api/orders`
11. Reviews — `/api/reviews`
12. Payments — `/api/payments/esewa` (full ePay v2 flow)
12A. Payments — `/api/payments/khalti` (Khalti KPG-2, v1.3)
13. Admin — `/api/admin`
14. Error code catalogue
15. Endpoint index

---

## 1. Conventions

### 1.1 Base URL & format
- Base URL: `${VITE_API_URL}` = `http://localhost:5000/api` in dev. All paths below are relative to `/api`.
- Request/response bodies: `application/json; charset=utf-8`, except image uploads (`multipart/form-data`).
- Dates: ISO-8601 UTC strings (`"2026-12-16T09:45:00.000Z"`), except `scheduledDate` (`"YYYY-MM-DD"`, Kathmandu local date) and `timeSlot` (`"HH:mm-HH:mm"`, Kathmandu local time).
- Money: **integers in NPR** (no decimals, no currency symbol). Client formats as `Rs. 1,981` (`Intl.NumberFormat('en-IN')`).
- IDs: 24-char hex Mongo ObjectId strings, field name `_id`.

### 1.2 Authentication
- `POST /auth/login`, `/auth/register`, `/auth/reset-password/:token` set an HTTP-only cookie `token` (JWT, 7 days). The token is **never** in a response body.
- Client axios instance: `withCredentials: true`. No `Authorization` header is used.
- Access levels used below:
  - **public** — no auth.
  - **optional** — public, but `req.user` populated if a valid cookie exists.
  - **customer** — `protect` (any logged-in user, customer or admin).
  - **admin** — `protect, authorize('admin')`.
- Missing/invalid/expired cookie on protected route → `401 UNAUTHORIZED` (or `401 TOKEN_INVALID` for malformed/expired/pre-password-change token). Wrong role → `403 FORBIDDEN`.

### 1.3 Standard success envelope

```json
{
  "success": true,
  "message": "Optional human-readable message",
  "data": { },
  "meta": { }
}
```
- `data` is always present (object, array, or `null`).
- `message` optional (present on mutations).
- `meta` only present on paginated lists (see 1.5) or where stated.

### 1.4 Standard error envelope

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request data",
    "details": [
      { "field": "email", "message": "Invalid email address" }
    ]
  }
}
```
- `code`: machine-readable, from §14. `message`: safe for display. `details`: optional array (validation errors, stock failures, etc.).
- Never includes stack traces when `NODE_ENV=production`. In development the handler MAY add `error.stack`.
- Mapping in the central error handler:
  - zod failure → `400 VALIDATION_ERROR`, `details[].field` = dotted path (`items.0.quantity`).
  - Mongoose `ValidationError` → `400 VALIDATION_ERROR`.
  - Mongoose `CastError` → `400 INVALID_ID` (`details: [{ field: <path>, message: "Invalid id" }]`).
  - Duplicate key `11000` → `409 DUPLICATE_KEY` (`details: [{ field: <key> }]`), unless a more specific code is thrown by the service (e.g. `EMAIL_TAKEN`).
  - `JsonWebTokenError` / `TokenExpiredError` → `401 TOKEN_INVALID`.
  - Multer `LIMIT_FILE_SIZE` → `413 FILE_TOO_LARGE`; `LIMIT_FILE_COUNT`/`LIMIT_UNEXPECTED_FILE` → `400 TOO_MANY_FILES`.
  - Malformed JSON body → `400 INVALID_JSON`.
  - JSON body > 100 kB (`entity.too.large`) → `413 PAYLOAD_TOO_LARGE`.
  - Unknown route → `404 ROUTE_NOT_FOUND`.
  - Anything else → `500 INTERNAL_ERROR` ("Something went wrong").

### 1.5 Pagination, filtering, sorting
- Query: `page` (int ≥ 1, default 1), `limit` (int 1–max, default per endpoint). Invalid values → `400 VALIDATION_ERROR`.
- Multi-value filters use **comma-separated** strings: `?category=custom-cakes,cookies&dietary=Eggless,Vegan`.
- Booleans in query: `"true"` / `"false"`.
- Paginated response:

```json
{
  "success": true,
  "data": [ ],
  "meta": {
    "pagination": {
      "page": 2,
      "limit": 12,
      "total": 37,
      "totalPages": 4,
      "hasNextPage": true,
      "hasPrevPage": true
    }
  }
}
```
`totalPages = max(1, ceil(total / limit))`. A `page` beyond `totalPages` returns `data: []` (not an error).

### 1.6 Rate limits
- Global `/api/*`: 300 requests / 15 min / IP. Auth (`/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password/:token`, and from v1.4 `/auth/verify-email/:token`, `/auth/resend-verification`): 10 / 15 min / IP.
- Exceeded → `429 RATE_LIMITED` with the standard error envelope (configure the limiter's `handler`). Standard `RateLimit-*` headers on.
- Disabled when `NODE_ENV=test` unless `RATE_LIMIT_IN_TEST=true`.

---

## 2. Shared object shapes

### 2.1 `User` (public shape — never includes password/reset/verification token fields)
`isEmailVerified` (v1.4) is always a boolean, `false` until the user opens the verification link or completes a password reset. It cannot be set through register or `PATCH /auth/me`.
```json
{
  "_id": "6760a1f2c3b4d5e6f7a8b9c0",
  "name": "Sita Sharma",
  "email": "sita@bakery.com",
  "role": "customer",
  "phone": "9841234567",
  "isEmailVerified": false,
  "addresses": [ /* Address */ ],
  "wishlist": ["6760b0000000000000000001"],
  "createdAt": "2026-12-16T09:00:00.000Z",
  "updatedAt": "2026-12-16T09:00:00.000Z"
}
```

### 2.2 `Address`
```json
{
  "_id": "6760a1f2c3b4d5e6f7a8b9d1",
  "label": "Home",
  "fullName": "Sita Sharma",
  "phone": "9841234567",
  "street": "House 12, Ganesh Marg",
  "area": "Baneshwor",
  "city": "Kathmandu",
  "landmark": "Near Everest Bank",
  "isDefault": true
}
```

### 2.3 `Category`
```json
{
  "_id": "6760c0000000000000000001",
  "name": "Custom Cakes",
  "slug": "custom-cakes",
  "description": "Celebration cakes made to order.",
  "image": { "url": "https://res.cloudinary.com/.../custom-cakes.jpg", "publicId": "bakery-products/categories/abc" },
  "isActive": true,
  "sortOrder": 1,
  "productCount": 3,
  "createdAt": "…", "updatedAt": "…"
}
```
`productCount` = number of **active** products (public) / all products (admin list).

### 2.4 `ProductCard` (list item)
```json
{
  "_id": "6760b0000000000000000001",
  "name": "Belgian Chocolate Truffle Cake",
  "slug": "belgian-chocolate-truffle-cake",
  "category": { "_id": "6760c0000000000000000001", "name": "Custom Cakes", "slug": "custom-cakes" },
  "primaryImage": "https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800",
  "minPrice": 900,
  "variants": [
    { "_id": "6760b1000000000000000001", "label": "500g", "weightGrams": 500, "price": 900 },
    { "_id": "6760b1000000000000000002", "label": "1kg",  "weightGrams": 1000, "price": 1500 },
    { "_id": "6760b1000000000000000003", "label": "2kg",  "weightGrams": 2000, "price": 2800 }
  ],
  "dietaryTags": ["Eggless"],
  "ratingAverage": 4.6,
  "ratingCount": 12,
  "stock": 8,
  "inStock": true,
  "isLowStock": false,
  "leadTimeHours": 24,
  "leadTimeLabel": "Requires 24h advance notice",
  "isFeatured": true,
  "isSeasonal": false,
  "soldCount": 54,
  "createdAt": "…"
}
```

### 2.5 `Product` (detail) = `ProductCard` plus
```json
{
  "description": "Three layers of dark chocolate sponge…",
  "images": [ { "_id": "6760b2…01", "url": "https://…", "publicId": "bakery-products/xyz", "alt": "Chocolate cake" } ],
  "flavors": ["Dark Chocolate", "Milk Chocolate"],
  "sponges": ["Chocolate", "Vanilla"],
  "frostings": ["Ganache", "Buttercream"],
  "allowsInscription": true,
  "allergens": ["Gluten", "Dairy"],
  "ingredients": ["Flour", "Cocoa", "Butter", "Sugar", "Cream"],
  "tags": ["chocolate", "birthday"],
  "shelfLifeDays": 3,
  "isActive": true,
  "updatedAt": "…"
}
```

### 2.6 `PricedCart` (every cart endpoint returns this)
```json
{
  "_id": "6760d0000000000000000001",
  "items": [
    {
      "_id": "6760d1000000000000000001",
      "product": {
        "_id": "6760b0000000000000000001",
        "name": "Belgian Chocolate Truffle Cake",
        "slug": "belgian-chocolate-truffle-cake",
        "primaryImage": "https://…",
        "stock": 8,
        "leadTimeHours": 24,
        "allowsInscription": true
      },
      "variantId": "6760b1000000000000000002",
      "variantLabel": "1kg",
      "flavor": "Dark Chocolate",
      "sponge": "Chocolate",
      "frosting": "Ganache",
      "inscription": "Happy Birthday Aama!",
      "unitPrice": 1500,
      "quantity": 1,
      "lineTotal": 1500
    },
    {
      "_id": "6760d1000000000000000002",
      "product": { "_id": "6760b0000000000000000007", "name": "Butter Croissant", "slug": "butter-croissant", "primaryImage": "https://…", "stock": 40, "leadTimeHours": 0, "allowsInscription": false },
      "variantId": "6760b1000000000000000020",
      "variantLabel": "Single",
      "flavor": "", "sponge": "", "frosting": "", "inscription": "",
      "unitPrice": 150,
      "quantity": 2,
      "lineTotal": 300
    }
  ],
  "itemCount": 3,
  "coupon": { "code": "WELCOME10", "type": "percentage", "value": 10, "description": "10% off" },
  "couponError": null,
  "removedItems": [],
  "leadTimeHours": 24,
  "pricing": {
    "fulfillmentType": "delivery",
    "subtotal": 1800,
    "discount": 180,
    "taxableAmount": 1620,
    "taxRate": 0.13,
    "tax": 211,
    "deliveryFee": 150,
    "freeDeliveryThreshold": 2000,
    "amountToFreeDelivery": 380,
    "total": 1981
  }
}
```
- `itemCount` = Σ quantity. `leadTimeHours` = `max(settings.minPrepHours, max product leadTimeHours)` (0 lines → 0).
- **v1.2:** `pricing` gains `"pricesIncludeTax": false`. `freeDeliveryThreshold` may be `null` (free delivery off), in which case `amountToFreeDelivery` is `0`. All numbers come from `computePricing(..., settings)` (SPEC §17.3). The client displays these values and never recomputes them.
- `pricing.fulfillmentType` defaults to `"delivery"`; pass `?fulfillmentType=pickup` on `GET /cart` to price for pickup (deliveryFee 0).
- `amountToFreeDelivery = max(0, 2000 − taxableAmount)` (0 for pickup).
- `couponError`: `null` or `{ "code": "COUPON_MIN_ORDER", "message": "Add Rs. 300 more to use SWEET200" }` — set when a stored coupon became invalid during this read; the coupon is then removed from the cart and `coupon` is `null`.
- `removedItems`: lines dropped during this read: `[{ "productId": "…", "name": "Seasonal Stollen", "reason": "PRODUCT_UNAVAILABLE" | "VARIANT_UNAVAILABLE" }]`.
- Empty cart: `items: []`, `itemCount: 0`, all pricing numbers `0`.

### 2.7 `OrderSummary` (list item)
```json
{
  "_id": "6760e0000000000000000001",
  "orderNumber": "BK-261216-7QK2M",
  "createdAt": "2026-12-16T09:45:00.000Z",
  "status": "Pending",
  "paymentMethod": "eSewa",
  "paymentStatus": "Pending",
  "isPaid": false,
  "fulfillment": { "type": "delivery", "scheduledDate": "2026-12-17", "timeSlot": "16:00-18:00" },
  "itemCount": 3,
  "previewImage": "https://…",
  "hasInscription": true,
  "total": 1981,
  "customer": { "name": "Sita Sharma", "email": "sita@bakery.com", "phone": "9841234567" }
}
```
(`customer` included in admin lists only.)

### 2.8 `Order` (detail)
```json
{
  "_id": "6760e0000000000000000001",
  "orderNumber": "BK-261216-7QK2M",
  "user": "6760a1f2c3b4d5e6f7a8b9c0",
  "customer": { "name": "Sita Sharma", "email": "sita@bakery.com", "phone": "9841234567" },
  "items": [
    {
      "_id": "6760e1000000000000000001",
      "product": "6760b0000000000000000001",
      "name": "Belgian Chocolate Truffle Cake",
      "slug": "belgian-chocolate-truffle-cake",
      "image": "https://…",
      "variantId": "6760b1000000000000000002",
      "variantLabel": "1kg",
      "flavor": "Dark Chocolate",
      "sponge": "Chocolate",
      "frosting": "Ganache",
      "inscription": "Happy Birthday Aama!",
      "unitPrice": 1500,
      "quantity": 1,
      "lineTotal": 1500,
      "leadTimeHours": 24
    }
  ],
  "hasInscription": true,
  "fulfillment": {
    "type": "delivery",
    "scheduledDate": "2026-12-17",
    "timeSlot": "16:00-18:00",
    "address": { "label": "Home", "fullName": "Sita Sharma", "phone": "9841234567", "street": "House 12, Ganesh Marg", "area": "Baneshwor", "city": "Kathmandu", "landmark": "Near Everest Bank" }
  },
  "pricing": { "subtotal": 1800, "couponCode": "WELCOME10", "discount": 180, "taxableAmount": 1620, "taxRate": 0.13, "tax": 211, "deliveryFee": 150, "total": 1981 },
  "paymentMethod": "eSewa",
  "paymentStatus": "Pending",
  "isPaid": false,
  "paidAt": null,
  "refundedAt": null,
  "esewa": { "transactionUuid": "BK-261216-7QK2M-1", "transactionCode": null, "refId": null, "verifiedAt": null },
  "expiresAt": "2026-12-16T10:15:00.000Z",
  "status": "Pending",
  "statusHistory": [
    { "status": "Pending", "at": "2026-12-16T09:45:00.000Z", "byRole": "customer", "note": "Order placed" }
  ],
  "notes": "Please call before delivery",
  "stockShortfall": false,
  "deliveredAt": null,
  "cancelledAt": null,
  "cancelReason": "",
  "canCancel": true,
  "canPay": true,
  "createdAt": "2026-12-16T09:45:00.000Z",
  "updatedAt": "2026-12-16T09:45:00.000Z"
}
```
- `canCancel` (computed) = `settings.customerCancellableStatuses.includes(status)`. The default is `["Pending"]`, which matches v1.1.
- **v1.2 snapshot fields:**
  - `pricing.pricesIncludeTax` (boolean);
  - `items[].dietaryTags` and `items[].allergens` (string arrays; `[]` on pre-v1.2 orders);
  - `fulfillment.pickupLocation` (string, pickup orders only; `null`/absent on old orders, where the client falls back to `settings.pickupAddress`).
  - Order rendering, invoices and kitchen slips use only these snapshots.
- `canPay` (computed) = `paymentMethod ∈ {"eSewa", "Khalti", "Stripe"} && !isPaid && status === "Pending" && expiresAt > now` (v1.3: Khalti added; v1.5: Stripe added).
- **v1.3:** Khalti orders carry `"khalti": { "pidx": "HT6o6PEZRWFJ5ygavzHWd5", "paymentUrl": "https://test-pay.khalti.com/?pidx=HT6o6PEZRWFJ5ygavzHWd5", "expiresAt": "…", "transactionId": null, "lookupStatus": null, "mobile": null }`. `mobile` is masked for customers (e.g. `98XXXXXX03`). `khalti.attempts` and `khalti.attempt` are admin-only. For non-Khalti orders, `khalti` is `null` or absent.
- **v1.5:** Stripe orders carry `"stripe": { "sessionId": "cs_test_a1…", "paymentIntentId": null, "status": "open" }`. The hosted-page `url` is never serialized (it is returned only by the place-order and initiate responses). `stripe.attempts` and `stripe.verifiedAt` are admin-only. Non-Stripe orders: `stripe` is `null` or absent.
- `esewa.attempts`, `stockDecremented`, `couponCounted` are **admin-only** fields (omitted for customers).

### 2.9 `Review`
```json
{
  "_id": "6760f0000000000000000001",
  "product": "6760b0000000000000000001",
  "user": { "_id": "6760a1f2c3b4d5e6f7a8b9c0", "name": "Sita S." },
  "rating": 5,
  "title": "Best cake in Kathmandu",
  "comment": "Moist, rich and the inscription was perfect.",
  "isVerifiedPurchase": true,
  "isHidden": false,
  "createdAt": "…", "updatedAt": "…"
}
```
Public responses show the reviewer's first name + last initial (`"Sita S."`). Admin responses include full `name` and `email`.

### 2.10 `Coupon` (admin shape)
```json
{
  "_id": "6761000000000000000000a1",
  "code": "SWEET200",
  "description": "Rs. 200 off orders over Rs. 1,500",
  "type": "flat",
  "value": 200,
  "maxDiscount": null,
  "minOrderValue": 1500,
  "startsAt": "2026-12-01T00:00:00.000Z",
  "expiresAt": "2027-06-01T00:00:00.000Z",
  "maxUses": 500,
  "usedCount": 12,
  "isActive": true,
  "isExpired": false,
  "isExhausted": false,
  "createdAt": "…", "updatedAt": "…"
}
```

---

## 3. Health

### `GET /health` — public
`200`
```json
{ "success": true, "data": { "status": "ok", "uptime": 123.45, "db": "connected", "timestamp": "2026-12-16T09:45:00.000Z" } }
```
`db` ∈ `connected | disconnected` (from `mongoose.connection.readyState`). Always 200 if the process is up.

---

## 3A. Store settings — `/api/settings` (v1.2)

### 3A.1 `GET /settings` — public
Returns the public storefront configuration (SPEC §17.2). Responses carry `Cache-Control: no-store`; the client caches the result in `SettingsContext`.
`200`
```json
{
  "success": true,
  "data": {
    "settings": {
      "deliveryEnabled": true,
      "pickupEnabled": true,
      "deliveryFee": 150,
      "freeDeliveryThreshold": 2000,
      "minDeliveryOrder": 500,
      "taxRate": 0.13,
      "pricesIncludeTax": false,
      "serviceableCities": ["Kathmandu", "Lalitpur", "Bhaktapur"],
      "esewaEnabled": true,
      "esewaAvailable": true,
      "stripeEnabled": true,
      "stripeAvailable": true,
      "stripeTestMode": true,
      "khaltiEnabled": true,
      "codEnabled": true,
      "defaultLeadTimeHours": 0,
      "minPrepHours": 2,
      "bookingWindowDays": 14,
      "deliverySlots": ["10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00", "18:00-20:00"],
      "pickupSlots": ["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00", "18:00-20:00"],
      "storeName": "Artisan Bakery",
      "pickupAddress": "Artisan Bakery, Jhamsikhel Road, Lalitpur",
      "storeHoursText": "Open daily · 8:00 AM – 8:00 PM",
      "contact": { "phone": "", "email": "", "whatsapp": "" },
      "social": { "instagram": "", "facebook": "", "tiktok": "" },
      "announcement": { "enabled": false, "text": "", "linkUrl": "", "linkLabel": "" },
      "seasonalBanner": { "enabled": true, "eyebrow": "…", "title": "…", "body": "…", "couponCode": "WELCOME10", "ctaLabel": "Shop seasonal", "ctaUrl": "/shop?category=seasonal-specials" },
      "inscriptionMaxLength": 60,
      "customerCancellableStatuses": ["Pending"],
      "onlinePaymentWindowMinutes": 30,
      "updatedAt": "2026-12-17T08:00:00.000Z"
    },
    "timeZone": "Asia/Kathmandu",
    "limits": {
      "maxLineQty": 20,
      "maxCartLines": 30,
      "maxAddresses": 5,
      "orderNotesMax": 300,
      "maxProductImages": 8,
      "maxUploadBytes": 5242880,
      "allowedImageMime": ["image/jpeg", "image/png", "image/webp"],
      "passwordResetTtlMinutes": 30
    }
  }
}
```
**v1.4:** `esewaAvailable` = server env `ESEWA_ENABLED` (SPEC §19). `esewaEnabled` is the **effective** value: the stored toggle AND `esewaAvailable`. The stored value is never modified by this. Clients hide eSewa everywhere when `esewaEnabled` is false.
**v1.5:** `stripeAvailable` = a `STRIPE_SECRET_KEY` is set; `stripeTestMode` = the key starts with `sk_test_` or `rk_test_`; `stripeEnabled` is effective (stored AND `stripeAvailable`), exactly like eSewa.
Not included: `lowStockThreshold`, `slotCapacity`, `updatedBy`, `key`, `_id`, `createdAt`. Never errors except `500`.

Admin read/write endpoints: §13.13 and §13.14.

---

## 4. Auth & profile — `/api/auth`

Validation reused below:
- `name`: string, trim, 2–60.
- `email`: string, trim, lowercase, valid email, ≤ 254.
- `password`: 8–64 chars, regex `^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$` ("at least one uppercase, one lowercase and one number").
- `phone`: optional, `^(\+977)?9[78]\d{8}$`; empty string → unset.

### 4.1 `POST /auth/register` — public, auth limiter
v1.4: the user is created with `isEmailVerified: false` and exactly one email is sent: the verification email, link `${CLIENT_URL}/verify-email/<token>` (token valid 24 h). The welcome email is no longer sent. An unverified user can log in but cannot place an order (`403 EMAIL_NOT_VERIFIED`, §10.2).
Body:
```json
{ "name": "Sita Sharma", "email": "sita@bakery.com", "password": "Customer@1234", "phone": "9841234567" }
```
(`role` or any other key is stripped.)
`201` + `Set-Cookie: token=…; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`
```json
{ "success": true, "message": "Account created", "data": { "user": { /* User */ } } }
```
Errors: `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN`, `429 RATE_LIMITED`.

### 4.2 `POST /auth/login` — public, auth limiter
Body: `{ "email": "sita@bakery.com", "password": "Customer@1234" }`
`200` + cookie: `{ "success": true, "message": "Logged in", "data": { "user": { /* User */ } } }`
Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` ("Invalid email or password"), `429 RATE_LIMITED`.

### 4.3 `POST /auth/logout` — public
Clears cookie (same options, `Max-Age=0`). `200` `{ "success": true, "message": "Logged out", "data": null }`

### 4.4 `GET /auth/me` — customer
`200` `{ "success": true, "data": { "user": { /* User */ } } }`
Errors: `401 UNAUTHORIZED`, `401 TOKEN_INVALID`.

### 4.5 `PATCH /auth/me` — customer
Body (at least one field): `{ "name": "Sita K. Sharma", "phone": "9801234567" }`. `email`, `role`, `password` are stripped.
`200` `{ "success": true, "message": "Profile updated", "data": { "user": { /* User */ } } }`
Errors: `400 VALIDATION_ERROR`, `401`.

### 4.6 `PATCH /auth/me/password` — customer
Body: `{ "currentPassword": "Customer@1234", "newPassword": "NewPass@5678" }` (`newPassword` must differ from current → else `400 VALIDATION_ERROR`).
`200` + **new cookie** re-issued: `{ "success": true, "message": "Password updated", "data": null }`
Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (wrong current password), `401`.

### 4.7 `POST /auth/forgot-password` — public, auth limiter
Body: `{ "email": "sita@bakery.com" }`
`200` always (even if no account): `{ "success": true, "message": "If an account exists for that email, a reset link has been sent.", "data": null }`
Errors: `400 VALIDATION_ERROR`, `429 RATE_LIMITED`.

### 4.8 `POST /auth/reset-password/:token` — public, auth limiter
Params: `token` = 64 hex chars. Body: `{ "password": "NewPass@5678" }`
`200` + cookie: `{ "success": true, "message": "Password reset successful", "data": { "user": { /* User */ } } }`
v1.4: success also sets `isEmailVerified = true` (the user proved they own the inbox).
Errors: `400 VALIDATION_ERROR`, `400 RESET_TOKEN_INVALID` ("Reset link is invalid or has expired").

### 4.8A `POST /auth/verify-email/:token` — public, auth limiter (v1.4)
Params: `token` = 64 hex chars (`/^[a-f\d]{64}$/i`). No body. Does **not** log anyone in or set a cookie. Single use (atomic).
`200` `{ "success": true, "message": "Email verified", "data": { "verified": true } }`
Errors: `400 VERIFY_TOKEN_INVALID` ("Verification link is invalid or has expired") for a malformed, unknown, expired or already used token; `429 RATE_LIMITED`.

### 4.8B `POST /auth/resend-verification` — customer, auth limiter (v1.4)
No body. Issues a new token; the previous link stops working.
`200` `{ "success": true, "message": "Verification email sent", "data": null }`
Already verified → `200` `{ "success": true, "message": "Your email is already verified", "data": null }` and no email is sent.
If the last link was issued less than 60 s ago → `429 RATE_LIMITED` ("Please wait a minute before requesting another email.").
Errors: `401 UNAUTHORIZED`, `429 RATE_LIMITED`.

### 4.9 Addresses — customer

#### `GET /auth/addresses`
`200` `{ "success": true, "data": { "addresses": [ /* Address */ ] } }`. In v1.2 each address also carries a computed `"serviceable": boolean` (its city is in `settings.serviceableCities`). The same flag appears in every endpoint that returns `addresses`. On add/edit, `city` must be in the current `serviceableCities` → else `400 VALIDATION_ERROR` (field `city`). It is validated in the service; the Mongoose enum is removed.

#### `POST /auth/addresses`
Body:
```json
{ "label": "Office", "fullName": "Sita Sharma", "phone": "9841234567", "street": "Trade Tower, Thapathali", "area": "Thapathali", "city": "Kathmandu", "landmark": "", "isDefault": false }
```
Rules: SPEC §4.1 US-A6. `201` `{ "success": true, "message": "Address added", "data": { "addresses": [ /* all addresses */ ] } }`
Errors: `400 VALIDATION_ERROR` (incl. city not in Kathmandu/Lalitpur/Bhaktapur), `400 ADDRESS_LIMIT`.

#### `PATCH /auth/addresses/:addressId`
Body: any subset of the address fields. `200` `{ …, "message": "Address updated", "data": { "addresses": [ … ] } }`
Errors: `400`, `404 ADDRESS_NOT_FOUND`.

#### `DELETE /auth/addresses/:addressId`
`200` `{ …, "message": "Address removed", "data": { "addresses": [ … ] } }`. Errors: `404 ADDRESS_NOT_FOUND`.

---

## 5. Products — `/api/products`

### 5.1 `GET /products` — public
Query:

| Param | Type | Rules |
|---|---|---|
| `page` | int | ≥ 1, default 1 |
| `limit` | int | 1–48, default 12 |
| `search` | string | trim, 2–50 chars; escaped, case-insensitive match on `name` or `tags` |
| `category` | csv of slugs | each `^[a-z0-9-]+$`, max 5; unknown slugs simply match nothing |
| `dietary` | csv | each ∈ DietaryTag; product must contain **all** |
| `minPrice` / `maxPrice` | int | 0–100000; `minPrice ≤ maxPrice` else 400; compares `minPrice` field |
| `minRating` | number | 1–5 |
| `featured` | `"true"` | only featured |
| `seasonal` | `"true"` | only seasonal |
| `inStock` | `"true"` | only `stock > 0` |
| `sort` | enum | `newest` (default), `price_asc`, `price_desc`, `top_rated`, `best_selling` |

Always filters `isActive: true` and active category.
`200`
```json
{
  "success": true,
  "data": [ /* ProductCard */ ],
  "meta": {
    "pagination": { "page": 1, "limit": 12, "total": 15, "totalPages": 2, "hasNextPage": true, "hasPrevPage": false },
    "priceRange": { "min": 120, "max": 3000 }
  }
}
```
`meta.priceRange` = min/max `minPrice` of all active products (ignoring filters) — used to set the slider bounds.
Errors: `400 VALIDATION_ERROR`.

### 5.2 `GET /products/:idOrSlug` — public
`idOrSlug`: 24-hex id or slug. Inactive product → `404 PRODUCT_NOT_FOUND` for non-admins (admins with cookie see it — route uses **optional** auth).
`200` `{ "success": true, "data": { "product": { /* Product */ }, "related": [ /* up to 4 ProductCard, same category, active, excluding self */ ] } }`
Errors: `404 PRODUCT_NOT_FOUND`.

### 5.3 `POST /products` — admin
Body (JSON; images uploaded separately via 5.6):
```json
{
  "name": "Belgian Chocolate Truffle Cake",
  "description": "Three layers of dark chocolate sponge with ganache.",
  "category": "6760c0000000000000000001",
  "variants": [
    { "label": "500g", "weightGrams": 500, "price": 900 },
    { "label": "1kg", "weightGrams": 1000, "price": 1500 }
  ],
  "flavors": ["Dark Chocolate"],
  "sponges": ["Chocolate", "Vanilla"],
  "frostings": ["Ganache"],
  "allowsInscription": true,
  "dietaryTags": ["Eggless"],
  "allergens": ["Gluten", "Dairy"],
  "ingredients": ["Flour", "Cocoa"],
  "tags": ["chocolate", "birthday"],
  "shelfLifeDays": 3,
  "leadTimeHours": 24,
  "stock": 10,
  "isActive": true,
  "isFeatured": false,
  "isSeasonal": false
}
```
Validation: SPEC §12.3 (name 2–100; description 10–2000; category must exist → else `400 CATEGORY_NOT_FOUND`; variants 1–6, unique labels, integer price 1–100000; option arrays ≤ 10 items of 1–40 chars; dietary/allergens enums; ingredients ≤ 30 × ≤ 60 chars; tags ≤ 15 × ≤ 30 chars; shelfLifeDays 0–60; leadTimeHours int 0–168; stock int 0–9999). Fields `slug`, `minPrice`, `soldCount`, `ratingAverage`, `ratingCount`, `images` are server-managed and stripped.
`201` `{ "success": true, "message": "Product created", "data": { "product": { /* Product */ } } }`
Errors: `400 VALIDATION_ERROR`, `400 CATEGORY_NOT_FOUND`, `401`, `403`.

### 5.4 `PATCH /products/:id` — admin
Body: any subset of 5.3 fields. If `variants` is sent it **replaces** the whole array; include existing `_id` on variants to keep their ids (so carts keep working); variants without `_id` are new. `name` change regenerates `slug`.
`200` `{ …, "message": "Product updated", "data": { "product": { … } } }`
Errors: `400`, `404 PRODUCT_NOT_FOUND`, `401`, `403`.

### 5.5 `DELETE /products/:id` — admin (v1.2: archive-or-delete)
- If the product appears in **any** order (`Order.exists({ 'items.product': id })`), it is **soft-archived**:
  - sets `isArchived: true`, `archivedAt`, `isActive: false`, `isFeatured: false`;
  - pulls it from wishlists;
  - keeps its images and reviews.
- Otherwise it is **hard-deleted**: all Cloudinary assets with a non-empty `publicId` are destroyed, its reviews are deleted, and it is pulled from wishlists. Cloudinary failures are logged, not fatal.
- Archiving an already-archived product → `200` (idempotent). See SPEC §17.6.

`200` (archived)
```json
{ "success": true, "message": "Product archived (it appears in past orders)", "data": { "archived": true, "product": { "_id": "…", "isArchived": true, "isActive": false } } }
```
`200` (hard-deleted) `{ "success": true, "message": "Product deleted", "data": { "archived": false, "product": null } }`
Errors: `404 PRODUCT_NOT_FOUND`.

Archived products: `GET /products` and `GET /products/:idOrSlug` treat them as non-existent (`404`, admins included; admins use `/admin/products?status=archived`). Cart, quote, merge and reorder report them as `PRODUCT_UNAVAILABLE`. `Product` (admin shape) gains `isArchived` and `archivedAt`.

### 5.11 `PATCH /products/:id/restore` — admin (v1.2)
Unarchives: sets `isArchived: false` and `archivedAt: null`, and leaves `isActive: false`.
`200` `{ "success": true, "message": "Product restored (inactive)", "data": { "product": { /* Product */ } } }`. Errors: `404 PRODUCT_NOT_FOUND`, `409 PRODUCT_NOT_ARCHIVED`.

### 5.6 `POST /products/:id/images` — admin, `multipart/form-data`
Field `images`: 1–8 files, each JPEG/PNG/WEBP ≤ 5 MB; optional text field `alt`. Total images after upload must be ≤ 8 → else `400 IMAGE_LIMIT` (checked **before** uploading). Uploaded to Cloudinary folder `bakery-products`; appended to `images`. If saving the product fails, uploaded assets are destroyed.
`201` `{ "success": true, "message": "2 image(s) uploaded", "data": { "product": { /* Product */ } } }`
Errors: `400 TOO_MANY_FILES`, `400 IMAGE_LIMIT`, `400 NO_FILES`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE`, `404 PRODUCT_NOT_FOUND`, `502 UPLOAD_FAILED`.

### 5.7 `DELETE /products/:id/images/:imageId` — admin
Removes image sub-document; destroys Cloudinary asset if `publicId` non-empty.
`200` `{ …, "message": "Image removed", "data": { "product": { … } } }`. Errors: `404 PRODUCT_NOT_FOUND`, `404 IMAGE_NOT_FOUND`.

### 5.8 `PATCH /products/:id/images/order` — admin
Body: `{ "imageIds": ["…", "…"] }` — must be a permutation of current image ids (first = primary) → else `400 VALIDATION_ERROR`.
`200` `{ …, "data": { "product": { … } } }`

### 5.9 `PATCH /products/:id/stock` — admin
Body: `{ "stock": 25 }` (absolute; int 0–9999).
`200` `{ …, "message": "Stock updated", "data": { "product": { "_id": "…", "stock": 25, "isLowStock": false } } }`

### 5.10 `PATCH /products/:id/toggles` — admin
Body: at least one of `{ "isActive": false, "isFeatured": true, "isSeasonal": false }` (booleans).
`200` `{ …, "message": "Product updated", "data": { "product": { "_id": "…", "isActive": false, "isFeatured": true, "isSeasonal": false } } }`

---

## 6. Categories — `/api/categories`

### 6.1 `GET /categories` — public
Returns active categories sorted by `sortOrder, name`, with `productCount` (active products).
`200` `{ "success": true, "data": [ /* Category */ ] }` (not paginated).

### 6.2 `GET /categories/:idOrSlug` — public
`200` `{ "success": true, "data": { "category": { … } } }`. Errors: `404 CATEGORY_NOT_FOUND` (also for inactive, non-admin).

### 6.3 `POST /categories` — admin
Body: `{ "name": "Seasonal Specials", "description": "…", "isActive": true, "sortOrder": 5 }`
`201` `{ …, "message": "Category created", "data": { "category": { … } } }`. Errors: `400`, `409 CATEGORY_EXISTS`.

### 6.4 `PATCH /categories/:id` — admin
Body: subset of 6.3. `200`. Errors: `400`, `404 CATEGORY_NOT_FOUND`, `409 CATEGORY_EXISTS`.

### 6.5 `PUT /categories/:id/image` — admin, multipart
Field `image`: exactly 1 file (JPEG/PNG/WEBP ≤ 5 MB) → Cloudinary folder `bakery-products/categories`; previous asset destroyed after successful save.
`200` `{ …, "message": "Category image updated", "data": { "category": { … } } }`. Errors as 5.6.

### 6.6 `DELETE /categories/:id` — admin
Blocked if any product references it. Destroys image asset.
`200` `{ "success": true, "message": "Category deleted", "data": null }`. Errors: `404 CATEGORY_NOT_FOUND`, `409 CATEGORY_HAS_PRODUCTS` (v1.2, replaces `CATEGORY_IN_USE`). The count includes archived products, and nothing is cascaded or reassigned automatically.
```json
{ "success": false, "error": { "code": "CATEGORY_HAS_PRODUCTS", "message": "Move or delete the 3 products in this category first", "details": [ { "field": "products", "count": 3, "archivedCount": 1, "message": "3 products use this category (1 archived)" } ] } }
```

Admin list including inactive categories: `GET /admin/categories` (§13).

---

## 7. Cart — `/api/cart`

`CartLineInput` (used by add, merge and quote):
```json
{
  "productId": "6760b0000000000000000001",
  "variantId": "6760b1000000000000000002",
  "quantity": 1,
  "flavor": "Dark Chocolate",
  "sponge": "Chocolate",
  "frosting": "Ganache",
  "inscription": "Happy Birthday Aama!"
}
```
Validation: ids 24-hex; `quantity` int 1–`limits.maxLineQty` (20); option strings trimmed, ≤ 40; `inscription` normalized (`trim()` then `/\s+/g → ' '`), ≤ `settings.inscriptionMaxLength` (default 60; zod hard cap 120, service enforces the setting), must not contain `<` or `>`. **Line identity (v1.2, SPEC §17.5):** `productId|variantId|flavor|sponge|frosting|normalizedInscription`, case-sensitive. Any difference makes a separate line. This applies identically to add, merge, quote, reorder and the client guest cart. Server-side semantic checks (in this order): product exists & active **and its category is active** (`404 PRODUCT_NOT_FOUND`; products in inactive categories are unavailable everywhere in cart/checkout — dropped on cart read as `PRODUCT_UNAVAILABLE`, and cause `409 CART_CHANGED` at order placement), variant belongs to product (`400 VARIANT_NOT_FOUND`), options (`400 INVALID_OPTION` with `details[].field` = `flavor|sponge|frosting` — required if product list non-empty, must be in list; must be empty if list empty), inscription only if `allowsInscription` (`400 INSCRIPTION_NOT_ALLOWED`), stock (`409 INSUFFICIENT_STOCK`, `details: [{ "field": "quantity", "message": "Only 3 left today", "available": 3 }]`).

### 7.1 `GET /cart` — customer
Query: `fulfillmentType` (`delivery` default | `pickup`).
`200` `{ "success": true, "data": { "cart": { /* PricedCart */ } } }` — creates an empty cart if none exists.

### 7.2 `POST /cart/items` — customer
Body: `CartLineInput`. If an identical line exists (SPEC US-K3) quantities are summed; sum > 20 → `400 MAX_QUANTITY_EXCEEDED`. Total product qty across lines > stock → `409 INSUFFICIENT_STOCK`. > 30 lines → `400 CART_LINE_LIMIT`.
`200` `{ "success": true, "message": "Added to cart", "data": { "cart": { /* PricedCart */ } } }`

### 7.3 `PATCH /cart/items/:itemId` — customer
Body: `{ "quantity": 3 }` (int 1–20). Stock rule applies.
`200` `{ …, "message": "Cart updated", "data": { "cart": { … } } }`. Errors: `404 CART_ITEM_NOT_FOUND`, `409 INSUFFICIENT_STOCK`.

### 7.4 `DELETE /cart/items/:itemId` — customer
`200` `{ …, "message": "Item removed", "data": { "cart": { … } } }`. Errors: `404 CART_ITEM_NOT_FOUND`.

### 7.5 `DELETE /cart` — customer
Clears items and coupon. `200` `{ …, "message": "Cart cleared", "data": { "cart": { /* empty PricedCart */ } } }`

### 7.6 `POST /cart/coupon` — customer
Body: `{ "code": "welcome10" }` (trimmed, uppercased, `^[A-Z0-9]{3,20}$`). Validated against current cart subtotal (SPEC §12.6). Empty cart → `400 EMPTY_CART`.
**v1.2:**
- A missing, empty or whitespace-only `code` → `400 VALIDATION_ERROR` (`details: [{ "field": "code", "message": "Enter a coupon code" }]`). It never reaches the DB lookup and never returns `COUPON_NOT_FOUND`.
- A well-formed code that doesn't exist → **400** `COUPON_NOT_FOUND`. 404 is reserved for admin `/coupons/:id`.
- Expired → `400 COUPON_EXPIRED`.
- The client trims the input and disables Apply while it is empty.
`200` `{ …, "message": "Coupon WELCOME10 applied", "data": { "cart": { … } } }`
Errors: `400 COUPON_NOT_FOUND | COUPON_INACTIVE | COUPON_NOT_STARTED | COUPON_EXPIRED | COUPON_USAGE_LIMIT | COUPON_MIN_ORDER`, `400 EMPTY_CART`.

### 7.7 `DELETE /cart/coupon` — customer
`200` `{ …, "message": "Coupon removed", "data": { "cart": { … } } }`

### 7.8 `POST /cart/merge` — customer — **Cart merge contract**
Called by the client **immediately after a successful login or register** if `localStorage.bakery_guest_cart.items` is non-empty.

Body:
```json
{ "items": [ /* CartLineInput, 0–30 items */ ] }
```
Algorithm (server):
1. Load/create the user's server cart.
2. For each guest item in order: run the semantic checks of §7 **except stock**. If a check fails, skip it and add `{ index, productId, name, reason }` to `skipped` (`name` = product name, or `null` if the product no longer exists) where `reason` ∈ `PRODUCT_UNAVAILABLE`, `VARIANT_UNAVAILABLE`, `INVALID_OPTION`, `INSCRIPTION_NOT_ALLOWED`, `CART_LINE_LIMIT`. A product whose category is inactive counts as `PRODUCT_UNAVAILABLE`.
3. If an identical line exists in the server cart (or earlier in this merge), add quantities; otherwise append a new line.
4. Cap each line at 20; a line reduced by this cap is reported in `adjusted` with reason `MAX_QUANTITY_EXCEEDED`. Then, per product, if total qty across lines > stock, reduce the **merged/newly added** lines (last first) until ≤ stock; reduced lines are reported in `adjusted` with reason `OUT_OF_STOCK` (lines reduced to 0 are removed, `granted: 0`).
   `adjusted[].reason` ∈ `MAX_QUANTITY_EXCEEDED`, `OUT_OF_STOCK`.
5. Server cart coupon is kept (re-validated on read). Guest coupons are not merged.
6. Never fails because of an individual item; only fails on body validation (`400`) or auth (`401`).

`200`
```json
{
  "success": true,
  "message": "Cart merged",
  "data": {
    "cart": { /* PricedCart */ },
    "mergeReport": {
      "mergedCount": 2,
      "skipped": [ { "index": 2, "productId": "6760b0000000000000000009", "name": "Seasonal Stollen", "reason": "PRODUCT_UNAVAILABLE" } ],
      "adjusted": [
        { "productId": "6760b0000000000000000003", "requested": 6, "granted": 4, "reason": "OUT_OF_STOCK" },
        { "productId": "6760b0000000000000000007", "requested": 25, "granted": 20, "reason": "MAX_QUANTITY_EXCEEDED" }
      ]
    }
  }
}
```
Client then **removes** `bakery_guest_cart` from `localStorage` and shows a toast if `skipped`/`adjusted` are non-empty. Idempotency note: calling merge twice with the same items doubles quantities — client must clear storage only after 200 and must not retry on success.

### 7.9 `POST /cart/quote` — public (guest pricing)
Body:
```json
{ "items": [ /* CartLineInput, 0–30 */ ], "couponCode": "WELCOME10", "fulfillmentType": "delivery" }
```
`couponCode` optional; an empty or whitespace-only value is treated as absent, with no error (v1.2). `fulfillmentType` optional (default `delivery`). Does not persist anything. Invalid lines are dropped and reported (same reasons as merge plus `OUT_OF_STOCK` when `stock === 0`). Each `skipped` entry is `{ index, productId, name, reason }` (`name` = product name, or `null` if the product no longer exists).
`200` `{ "success": true, "data": { "cart": { /* PricedCart, with "_id": null and items[]._id = null, plus each item has "index" (position in request) */ }, "skipped": [ { "index": 1, "productId": "6760b0000000000000000009", "name": null, "reason": "PRODUCT_UNAVAILABLE" } ] } }`
An invalid coupon does **not** error — it is reported in `cart.couponError`.

---

## 8. Wishlist — `/api/wishlist`

### 8.1 `GET /wishlist` — customer
`200` `{ "success": true, "data": { "items": [ /* ProductCard plus "isActive": boolean */ ] } }` (most recently added first; inactive products included with `isActive: false`; deleted products silently pulled).

### 8.2 `POST /wishlist/:productId` — customer
Idempotent (`$addToSet`). Product must exist & be active. Max 100 → `400 WISHLIST_LIMIT`.
`200` `{ "success": true, "message": "Saved to wishlist", "data": { "wishlist": ["6760b…01", "…"] } }`
Errors: `404 PRODUCT_NOT_FOUND`.

### 8.3 `DELETE /wishlist/:productId` — customer
Idempotent. `200` `{ "success": true, "message": "Removed from wishlist", "data": { "wishlist": [ … ] } }`

---

## 9. Coupons — `/api/coupons`

### 9.1 `POST /coupons/validate` — customer
Preview without applying. Body: `{ "code": "SWEET200", "subtotal": 1200 }` (subtotal optional; if omitted, uses the user's server cart subtotal). An empty or whitespace-only `code` → `400 VALIDATION_ERROR` (same rule as §7.6, v1.2).
`200`
```json
{ "success": true, "data": { "valid": true, "coupon": { "code": "SWEET200", "type": "flat", "value": 200, "description": "…" }, "discount": 200 } }
```
Invalid → `400` with the coupon error codes (§12.6 of SPEC), e.g.
```json
{ "success": false, "error": { "code": "COUPON_MIN_ORDER", "message": "Add Rs. 300 more to use SWEET200", "details": [ { "field": "code", "message": "Minimum order Rs. 1,500", "minOrderValue": 1500 } ] } }
```

### 9.2 `GET /coupons` — admin
Query: `page`, `limit` (≤ 50, default 20), `status` (`active` | `inactive` | `expired` | `all`, default `all`), `search` (code contains).
`200` paginated `Coupon[]`.

### 9.3 `POST /coupons` — admin
Body:
```json
{ "code": "SWEET200", "description": "Rs. 200 off orders over Rs. 1,500", "type": "flat", "value": 200, "minOrderValue": 1500, "maxDiscount": null, "startsAt": "2026-12-01T00:00:00.000Z", "expiresAt": "2027-06-01T00:00:00.000Z", "maxUses": 500, "isActive": true }
```
Rules: `code` `^[A-Z0-9]{3,20}$` (uppercased first); `percentage` → `value` 1–90, `maxDiscount` optional; `flat` → `value` 1–100000, `maxDiscount` must be null/absent; `expiresAt` must be in the future and after `startsAt`; `maxUses` null or int ≥ 1; `usedCount` stripped.
`201` `{ …, "message": "Coupon created", "data": { "coupon": { … } } }`. Errors: `400`, `409 COUPON_EXISTS`.

### 9.4 `PATCH /coupons/:id` — admin
Subset of 9.3 (`code` immutable — stripped). `maxUses` cannot be set below `usedCount` → `400 VALIDATION_ERROR`. Use `{ "isActive": false }` to deactivate.
`200` `{ …, "message": "Coupon updated", "data": { "coupon": { … } } }`. Errors: `404 COUPON_NOT_FOUND`.

### 9.5 `DELETE /coupons/:id` — admin
Only if `usedCount === 0` → else `409 COUPON_IN_USE`. `200` `{ "success": true, "message": "Coupon deleted", "data": null }`

---

## 10. Orders — `/api/orders`

### 10.1 `GET /orders/slots` — customer
Computes availability for the **current user's server cart**.
Query: `fulfillmentType` (required: `delivery` | `pickup`), `from` (optional `YYYY-MM-DD`, default today NPT), `days` (optional 1–15, default 15 → today … today+14). Dates after today+14 are **omitted** from `dates` (e.g. `from` = today+10 with `days=15` returns only 5 dates); dates before today → `400 VALIDATION_ERROR`.
`200`
```json
{
  "success": true,
  "data": {
    "timeZone": "Asia/Kathmandu",
    "now": "2026-12-16T09:45:00.000Z",
    "leadTimeHours": 24,
    "earliestAvailable": { "date": "2026-12-17", "timeSlot": "16:00-18:00" },
    "dates": [
      {
        "date": "2026-12-16",
        "available": false,
        "slots": [
          { "timeSlot": "10:00-12:00", "available": false, "reason": "PAST" },
          { "timeSlot": "16:00-18:00", "available": false, "reason": "LEAD_TIME" }
        ]
      },
      {
        "date": "2026-12-17",
        "available": true,
        "slots": [
          { "timeSlot": "14:00-16:00", "available": false, "reason": "LEAD_TIME" },
          { "timeSlot": "16:00-18:00", "available": true, "reason": null, "remaining": 9 },
          { "timeSlot": "18:00-20:00", "available": false, "reason": "FULL" }
        ]
      }
    ]
  }
}
```
(Examples abbreviated — every slot of the type is listed for every date.) Empty cart → `400 EMPTY_CART`.

### 10.2 `POST /orders` — customer — place order from server cart

Customers must have a confirmed email, otherwise `403 EMAIL_NOT_VERIFIED` (checked before validation; nothing is changed).
Body:
```json
{
  "fulfillmentType": "delivery",
  "scheduledDate": "2026-12-17",
  "timeSlot": "16:00-18:00",
  "addressId": "6760a1f2c3b4d5e6f7a8b9d1",
  "paymentMethod": "eSewa",
  "notes": "Please call before delivery"
}
```
Validation:
- `fulfillmentType` ∈ `delivery|pickup`; `scheduledDate` `^\d{4}-\d{2}-\d{2}$` & real date; `timeSlot` ∈ slot list for type; `paymentMethod` ∈ `eSewa|Khalti|Stripe|COD` (v1.3, v1.5); `notes` ≤ 300 (optional).
- `delivery` requires **either** `addressId` (one of the user's saved addresses → else `404 ADDRESS_NOT_FOUND`) **or** inline `address` object (Address fields without `_id`/`isDefault`; not saved to the profile). Both / neither → `400 VALIDATION_ERROR`. `pickup` ignores address fields.
- Any price/total/item fields in the body are stripped; items come from the server cart.

Server sequence (SPEC §§6–8):
1. Load cart; empty → `400 EMPTY_CART`. Lines with unavailable products → `409 CART_CHANGED` (`details` lists removed items; client must re-fetch cart).
2. Re-validate coupon → coupon error codes (400).
3. Compute pricing; delivery & `taxableAmount < 500` → `400 MIN_ORDER_NOT_MET`.
4. Date window → `400 DATE_OUT_OF_RANGE`; lead time → `400 LEAD_TIME_VIOLATION`; capacity → `409 SLOT_UNAVAILABLE`.
4a. (v1.2, read from `StoreSettings`)
   - fulfilment type disabled → `400 FULFILLMENT_UNAVAILABLE`;
   - payment method disabled → `400 PAYMENT_METHOD_UNAVAILABLE`;
   - delivery city not in `serviceableCities` → `400 CITY_NOT_SERVICEABLE`;
   - `timeSlot` not in the current slot list for the type → `400 VALIDATION_ERROR` (field `timeSlot`), validated in the service, not in static zod.

   Pickup orders snapshot `fulfillment.pickupLocation = settings.pickupAddress`. Items snapshot `dietaryTags` and `allergens`. `pricing` snapshots `taxRate` and `pricesIncludeTax`. `expiresAt = now + onlinePaymentWindowMinutes`.
5. Stock: COD → atomic decrement with rollback; eSewa → availability check. Failure → `409 INSUFFICIENT_STOCK`, `details: [{ "productId": "…", "name": "…", "requested": 3, "available": 1 }]`.
6. COD: increment coupon usage (fail → roll back stock, `400 COUPON_USAGE_LIMIT`).
7. Create order (`status: Pending`, `paymentStatus: Pending`, history entry `byRole: customer, note: "Order placed"`); eSewa: `expiresAt = now + 30 min`, generate `transaction_uuid` attempt 1.
8. Clear cart (items + coupon).
9. COD: send confirmation email.

`201` — COD:
```json
{ "success": true, "message": "Order placed", "data": { "order": { /* Order */ }, "payment": null } }
```
`201` — Khalti (v1.3, SPEC §18.3). The order is created first, then the server calls Khalti initiate:
```json
{
  "success": true,
  "message": "Order created. Redirecting to Khalti…",
  "data": {
    "order": { /* Order, paymentMethod "Khalti", khalti.pidx set */ },
    "payment": {
      "method": "Khalti",
      "paymentUrl": "https://test-pay.khalti.com/?pidx=HT6o6PEZRWFJ5ygavzHWd5",
      "pidx": "HT6o6PEZRWFJ5ygavzHWd5",
      "expiresAt": "2026-12-17T09:15:00.000Z"
    }
  }
}
```
`payment.expiresAt` is Khalti's `expires_at` for the pidx. The order itself expires at `order.expiresAt`. The client calls `window.location.assign(payment.paymentUrl)`.

`201` — Khalti, **initiate failed** (timeout, network error, 5xx, 401 or Khalti validation error). The order is **kept** as `Pending` / `paymentStatus: Pending`:
```json
{
  "success": true,
  "message": "Order created, but Khalti is unavailable right now",
  "data": {
    "order": { /* Order, khalti.pidx null, canPay true */ },
    "payment": {
      "method": "Khalti",
      "paymentUrl": null,
      "error": { "code": "PAYMENT_GATEWAY_UNAVAILABLE", "message": "We couldn't reach Khalti. You can retry, switch to Cash on Delivery, or pay later." }
    }
  }
}
```
The client then shows: Retry (`POST /payments/khalti/initiate`), Switch to COD (if `codEnabled`), View order / pay later (with a countdown), and technical details.

`201` — eSewa (`payment` = same object as §12.2 initiate response `data.payment`):
```json
{
  "success": true,
  "message": "Order created. Redirecting to eSewa…",
  "data": {
    "order": { /* Order */ },
    "payment": {
      "method": "eSewa",
      "gatewayUrl": "https://rc-epay.esewa.com.np/api/epay/main/v2/form",
      "fields": {
        "amount": "1620",
        "tax_amount": "211",
        "total_amount": "1981",
        "transaction_uuid": "BK-261216-7QK2M-1",
        "product_code": "EPAYTEST",
        "product_service_charge": "0",
        "product_delivery_charge": "150",
        "success_url": "http://localhost:5173/payment/esewa/success",
        "failure_url": "http://localhost:5173/payment/esewa/failure?orderId=6760e0000000000000000001",
        "signed_field_names": "total_amount,transaction_uuid,product_code",
        "signature": "sDclX6sOetr3SUMIKcbdGysH0VZ4HnojLzLtouRTvD8="
      },
      "expiresAt": "2026-12-16T10:15:00.000Z",
      "gatewayReachable": null
    }
  }
}
```
`payment.gatewayReachable` (v1.2) is `true | false | null`: the **cached** result of the §12.9 probe, or `null` if there is none. The server never waits on a probe for this field. The same field appears in the §12.4 initiate response.

### 10.3 `GET /orders/my` — customer
Query: `page`, `limit` (≤ 50, default 10), `status` (optional OrderStatus).
`200` paginated `OrderSummary[]` (newest first).

### 10.4 `GET /orders/:id` — customer (owner) or admin
Non-owner customer → `404 ORDER_NOT_FOUND` (do not reveal existence).
`200` `{ "success": true, "data": { "order": { /* Order */ } } }`

### 10.5 `PATCH /orders/:id/cancel` — customer (owner)
Body: `{ "reason": "Changed my plans" }` (optional, ≤ 200).
Only when `status` ∈ `settings.customerCancellableStatuses` (default `["Pending"]`; v1.2) → else `409 ORDER_NOT_CANCELLABLE`. Effects: SPEC §9 (restock if decremented, release coupon, `Paid` → `Refund Due`), history `byRole: customer`, status email.
`200` `{ …, "message": "Order cancelled", "data": { "order": { /* Order */ } } }`

### 10.7 `POST /orders/:id/switch-to-cod` — customer (owner) (v1.2)
Used when the eSewa gateway is unreachable or Khalti initiate failed (SPEC §17.7, §18). v1.3: allowed for unpaid **eSewa or Khalti** orders. Body: none (`{}`).
Preconditions, checked in this order:

| Condition | Error |
|---|---|
| order exists & belongs to user | `404 ORDER_NOT_FOUND` |
| `paymentMethod ∈ {"eSewa", "Khalti", "Stripe"}` (v1.3, v1.5) | `400 INVALID_PAYMENT_METHOD` |
| `isPaid === false` | `409 ORDER_ALREADY_PAID` |
| `status === "Pending"` | `409 ORDER_NOT_PAYABLE` |
| `expiresAt > now` | `410 ORDER_EXPIRED` |
| `settings.codEnabled` | `400 PAYMENT_METHOD_UNAVAILABLE` |
| stock available (atomic COD decrement with rollback) | `409 INSUFFICIENT_STOCK` (claim reverted) |

Steps:
1. Claim the order atomically with a conditional `findOneAndUpdate` on all the preconditions above. If the claim returns `null`, re-read the order and map its state to the table above.
2. Set `paymentMethod: "COD"`, `paymentStatus: "Pending"`, `expiresAt: null`.
3. Decrement stock and set `stockDecremented: true`.
4. Count coupon usage. A failure here is ignored; on success set `couponCounted: true`.
5. Push history with note "Payment method switched from eSewa to Cash on Delivery".
6. Send the COD confirmation email.

Pricing is unchanged.
`200` `{ "success": true, "message": "Switched to Cash on Delivery", "data": { "order": { /* Order, paymentMethod "COD", canPay false */ } } }`

### 10.6 `POST /orders/:id/reorder` — customer (owner)
Adds each order line to the server cart using current product data (same variantId, options, inscription; skip if invalid). Allowed for any order status.
`200`
```json
{
  "success": true,
  "message": "2 item(s) added to your cart",
  "data": {
    "cart": { /* PricedCart */ },
    "skipped": [ { "name": "Seasonal Stollen", "reason": "PRODUCT_UNAVAILABLE" } ]
  }
}
```
Reasons: `PRODUCT_UNAVAILABLE` (deleted, inactive, or in an inactive category), `VARIANT_UNAVAILABLE`, `INVALID_OPTION` (also used when the product no longer allows inscriptions — reorder does not emit `INSCRIPTION_NOT_ALLOWED`), `OUT_OF_STOCK`, `CART_LINE_LIMIT`. If nothing could be added → still `200`, message "No items could be added".

---

## 11. Reviews — `/api/reviews`

### 11.1 `GET /reviews/product/:productId` — public
Query: `page`, `limit` (≤ 20, default 5), `sort` (`newest` default | `rating_desc` | `rating_asc`).
Only `isHidden: false`.
`200`
```json
{
  "success": true,
  "data": [ /* Review */ ],
  "meta": {
    "pagination": { "page": 1, "limit": 5, "total": 12, "totalPages": 3, "hasNextPage": true, "hasPrevPage": false },
    "summary": { "ratingAverage": 4.6, "ratingCount": 12, "distribution": { "1": 0, "2": 0, "3": 1, "4": 3, "5": 8 } }
  }
}
```

### 11.2 `GET /reviews/eligibility/:productId` — customer
`200` `{ "success": true, "data": { "canReview": false, "reason": "ALREADY_REVIEWED", "review": { /* own Review */ } } }`
`reason` ∈ `null` (can review), `NOT_PURCHASED` (no Delivered order with the product), `ALREADY_REVIEWED`.

### 11.3 `POST /reviews` — customer
Body: `{ "productId": "6760b…01", "rating": 5, "title": "Best cake in Kathmandu", "comment": "Moist, rich and the inscription was perfect." }`
Rules: rating int 1–5; title ≤ 80; comment 10–1000; verified buyer (`403 REVIEW_NOT_ELIGIBLE`); one per product (`409 REVIEW_EXISTS`). Server sets `order` to the most recent qualifying Delivered order. Recalculates product rating.
`201` `{ …, "message": "Review posted", "data": { "review": { … } } }`. Errors: `404 PRODUCT_NOT_FOUND`.

### 11.4 `PATCH /reviews/:id` — customer (author only)
Body: subset of `rating`, `title`, `comment`. Non-author → `403 FORBIDDEN`. `200` `{ …, "data": { "review": { … } } }`

### 11.5 `DELETE /reviews/:id` — customer (author) or admin
`200` `{ "success": true, "message": "Review deleted", "data": null }`. Errors: `404 REVIEW_NOT_FOUND`, `403 FORBIDDEN`.

Admin moderation endpoints are in §13.

---

## 12. Payments — eSewa ePay v2 — `/api/payments/esewa`

### 12.1 Environment
| Var | Side | Dev value |
|---|---|---|
| `ESEWA_PRODUCT_CODE` | server | `EPAYTEST` |
| `ESEWA_SECRET_KEY` | server only | test key from `.env` (never sent to client, never logged) |
| `ESEWA_GATEWAY_URL` | server | `https://rc-epay.esewa.com.np/api/epay/main/v2/form` |
| `ESEWA_STATUS_CHECK_URL` | server | `https://rc.esewa.com.np/api/epay/transaction/status/` (v1.2 fix: **not** `rc-epay`; update `server/.env` and `.env.example`) |
| `CLIENT_URL` | server | `http://localhost:5173` (used to build success/failure URLs) |
| `TRUST_PROXY` | server (optional) | unset in dev. When set (e.g. `1`), passed to `app.set('trust proxy', …)` so rate limiting and `secure` cookies work behind a reverse proxy. Must be listed in `server/.env.example`. |
| `VITE_ESEWA_GATEWAY_URL` | client | same as `ESEWA_GATEWAY_URL` (client may use `payment.gatewayUrl` from the server instead; prefer the server value, fall back to env) |

eSewa test login (sandbox UI): eSewa ID `9806800001`–`9806800005`, password `Nepal@123`, MPIN/OTP `1122` / `123456` (public sandbox credentials published by eSewa — entered by the human tester, not by code).

### 12.2 Signature generation (server)
```
message   = `total_amount=${total_amount},transaction_uuid=${transaction_uuid},product_code=${product_code}`
signature = base64( HMAC_SHA256( key = ESEWA_SECRET_KEY, data = message ) )
```
- Values must be **exactly the same strings** that are posted in the form (e.g. `"1981"`, not `1981.00`). Amounts are formatted with `String(integer)`.
- `signed_field_names` = `"total_amount,transaction_uuid,product_code"` (exact order).
- Reference vector (test key, `total_amount=100,transaction_uuid=11-201-13,product_code=EPAYTEST`) → `5DZywcrTKD0gia/rsSMcrRHmJl+4Tbol6S+lWgdJ94E=`.
- Worked example vector (§6 SPEC): `total_amount=1981,transaction_uuid=BK-261216-7QK2M-1,product_code=EPAYTEST` → `sDclX6sOetr3SUMIKcbdGysH0VZ4HnojLzLtouRTvD8=`.

### 12.3 Form fields posted by the browser to `ESEWA_GATEWAY_URL` (method POST, `application/x-www-form-urlencoded`)

| Field | Value | Source |
|---|---|---|
| `amount` | `String(pricing.subtotal − pricing.discount)` | order |
| `tax_amount` | `String(pricing.tax)` | order |
| `product_service_charge` | `"0"` | constant |
| `product_delivery_charge` | `String(pricing.deliveryFee)` | order |
| `total_amount` | `String(pricing.total)` — must equal the sum of the four above | order |
| `transaction_uuid` | current attempt UUID, `^[A-Za-z0-9-]+$`, e.g. `BK-261216-7QK2M-1` | order.esewa.transactionUuid |
| `product_code` | `ESEWA_PRODUCT_CODE` | env |
| `success_url` | `${CLIENT_URL}/payment/esewa/success` (**no query string** — eSewa appends `?data=…`) | env |
| `failure_url` | `${CLIENT_URL}/payment/esewa/failure?orderId=<orderId>` | env + order |
| `signed_field_names` | `total_amount,transaction_uuid,product_code` | constant |
| `signature` | §12.2 | computed |

Client implementation: render a hidden `<form method="POST" action={payment.gatewayUrl}>` with one `<input type="hidden">` per field (names exactly as above), then `form.submit()` in an effect. Show a "Redirecting to eSewa…" screen.

### 12.4 `POST /payments/esewa/initiate` — customer (owner)
Used for retries ("Pay with eSewa" on order page / `/payment/esewa/pay/:orderId`). The first attempt's fields are already returned by `POST /orders`.
Body: `{ "orderId": "6760e0000000000000000001" }`
Rules: order belongs to user (`404 ORDER_NOT_FOUND`), `paymentMethod === "eSewa"` (`400 INVALID_PAYMENT_METHOD`), not paid (`409 ORDER_ALREADY_PAID`), `status === "Pending"` (`409 ORDER_NOT_PAYABLE`), `expiresAt > now` (`410 ORDER_EXPIRED`), `settings.esewaEnabled` (`400 PAYMENT_METHOD_UNAVAILABLE`, v1.2). Re-checks stock availability (`409 INSUFFICIENT_STOCK`). Generates a **new** `transaction_uuid` (`${orderNumber}-${attempts.length + 1}`), pushes to `esewa.attempts`, sets `esewa.transactionUuid`, resets `paymentStatus` to `Pending` if it was `Failed`. Does **not** extend `expiresAt`.
`200`
```json
{ "success": true, "data": { "payment": { "method": "eSewa", "gatewayUrl": "…", "fields": { /* §12.3 */ }, "expiresAt": "2026-12-16T10:15:00.000Z" } } }
```

### 12.5 eSewa success redirect → client → `POST /payments/esewa/verify` — optional auth

After payment eSewa redirects the browser to `success_url?data=<base64>`. The page `/payment/esewa/success` reads `data` from the query string (URL-decode it; `URLSearchParams` does this) and POSTs it to the server. The endpoint does **not** require a cookie (the signature is the proof), so it works even if the session expired.

Decoded `data` example (JSON):
```json
{
  "transaction_code": "000AWEO",
  "status": "COMPLETE",
  "total_amount": "1,981.0",
  "transaction_uuid": "BK-261216-7QK2M-1",
  "product_code": "EPAYTEST",
  "signed_field_names": "transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names",
  "signature": "Gez738XnKOmKacf7QL6xPCEU24CLkw/csGRRn0jtakY="
}
```
Note: eSewa may format `total_amount` with a thousands separator and decimal (`"1,981.0"`); the signature is computed over that **raw** string.

Request body: `{ "data": "eyJ0cmFuc2FjdGlvbl9jb2RlIjoiMDAwQVdFTyIs…" }` — string, 1–4096 chars, base64 charset `^[A-Za-z0-9+/=_-]+$`.

Verification steps (server, in order — `services/esewa.service.js`):
1. **Decode**: `Buffer.from(data, 'base64').toString('utf8')` → `JSON.parse`. Failure → `400 PAYMENT_PAYLOAD_INVALID`.
2. **Shape**: required string fields `transaction_code`, `status`, `total_amount`, `transaction_uuid`, `product_code`, `signed_field_names`, `signature` → else `400 PAYMENT_PAYLOAD_INVALID`.
3. **Signature**: `message = signed_field_names.split(',').map(f => \`${f}=${payload[f]}\`).join(',')`; `expected = base64(HMAC_SHA256(ESEWA_SECRET_KEY, message))`; compare with `crypto.timingSafeEqual` (equal-length buffers; length mismatch = invalid). `signed_field_names` must include at least `total_amount`, `transaction_uuid`, `product_code`, `status`. Mismatch → `400 PAYMENT_SIGNATURE_INVALID`.
4. **Product code**: `payload.product_code === ESEWA_PRODUCT_CODE` → else `400 PAYMENT_SIGNATURE_INVALID`.
5. **Find order** by `esewa.transactionUuid === payload.transaction_uuid` **or** `esewa.attempts.transactionUuid === payload.transaction_uuid` → else `404 ORDER_NOT_FOUND`.
6. **Idempotency (fast path)**: if `order.isPaid` → `200` with `alreadyProcessed: true` (no side effects).
7. **Status**: `payload.status === "COMPLETE"` → else `402 PAYMENT_NOT_COMPLETE` (`details: [{ "field": "status", "message": "PENDING" }]`).
8. **Amount**: `Number(payload.total_amount.replace(/,/g, ''))` must equal `order.pricing.total` (|diff| < 0.01) → else `400 PAYMENT_AMOUNT_MISMATCH`.
9. **Server-side status check** (injectable function `checkEsewaStatus({ productCode, totalAmount, transactionUuid })`):
   `GET ${ESEWA_STATUS_CHECK_URL}?product_code=EPAYTEST&total_amount=1981&transaction_uuid=BK-261216-7QK2M-1` (axios, timeout 10 s; `total_amount` = `String(order.pricing.total)`).
   Expected response:
   ```json
   { "product_code": "EPAYTEST", "transaction_uuid": "BK-261216-7QK2M-1", "total_amount": 1981.0, "status": "COMPLETE", "ref_id": "0001TS9" }
   ```
   Possible `status`: `COMPLETE`, `PENDING`, `FULL_REFUND`, `PARTIAL_REFUND`, `AMBIGUOUS`, `NOT_FOUND`, `CANCELED`. Anything other than `COMPLETE` → `402 PAYMENT_NOT_COMPLETE` (`details[0].message` = eSewa status). Network error/timeout/non-2xx → `502 PAYMENT_GATEWAY_UNAVAILABLE` (order unchanged; client shows "We couldn't confirm your payment yet" + Retry button that re-POSTs the same `data`).
10. **Atomic mark-paid**:
    ```js
    Order.findOneAndUpdate(
      { _id: order._id, isPaid: false },
      { $set: { isPaid: true, paidAt: now, paymentStatus: 'Paid', 'esewa.transactionUuid': payload.transaction_uuid,
                'esewa.transactionCode': payload.transaction_code, 'esewa.refId': status.ref_id, 'esewa.verifiedAt': now,
                expiresAt: null } },
      { new: true }
    )
    ```
    `null` result (lost a race) → re-read and return `200 alreadyProcessed: true`.
    **Late payment** (order `status === "Cancelled"` at this point): set instead `paymentStatus: "Refund Due"` (still `isPaid: true`), no stock/coupon side effects, respond `409 ORDER_EXPIRED`.
11. Winner only: atomic stock decrement (SPEC §8; shortfall → `stockShortfall: true` + history note), coupon usage increment, set `stockDecremented`/`couponCounted`, push history `{ status: "Pending", byRole: "system", note: "eSewa payment verified (ref 0001TS9)" }`, send confirmation email.

`200`
```json
{
  "success": true,
  "message": "Payment verified",
  "data": {
    "alreadyProcessed": false,
    "order": {
      "_id": "6760e0000000000000000001",
      "orderNumber": "BK-261216-7QK2M",
      "status": "Pending",
      "paymentStatus": "Paid",
      "isPaid": true,
      "paidAt": "2026-12-16T09:52:10.000Z",
      "total": 1981
    }
  }
}
```
Client then navigates to `/order-confirmation/:orderId` (that page needs login; if 401, redirect to login with `redirect` back).

### 12.6 `POST /payments/esewa/failure` — customer (owner)
Called by `/payment/esewa/failure?orderId=…` (page requires login; on 401 redirect to `/login?redirect=` back to the failure URL).
Body: `{ "orderId": "6760e0000000000000000001" }`
Requires `protect`. The order must belong to `req.user` — another user's order (or a non-existent one) → `404 ORDER_NOT_FOUND` (existence not revealed).
If the order is eSewa, not paid and `paymentStatus === "Pending"` → set `paymentStatus: "Failed"` (order stays `Pending` & payable until `expiresAt`). Otherwise no change. Never errors for state reasons (idempotent).
`200` — minimal response (only what the failure page needs):
```json
{ "success": true, "message": "Payment was not completed", "data": { "orderId": "6760e…01", "orderNumber": "BK-261216-7QK2M", "paymentStatus": "Failed", "canPay": true, "expiresAt": "2026-12-16T10:15:00.000Z" } }
```
`canPay` has the same definition as in §2.8. Errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `404 ORDER_NOT_FOUND`.

### 12.7 `POST /payments/esewa/status/:orderId` — customer (owner) or admin
Reconciliation when the browser never returned (closed tab). If the order is already paid (`isPaid: true`), returns immediately `200 { esewaStatus: "COMPLETE", alreadyProcessed: true, order }` **without** calling eSewa. Otherwise runs steps 9, 10, 11 using `order.esewa.transactionUuid` (and, if `NOT_FOUND`, each earlier attempt newest-first). Status-check `COMPLETE` → marks paid exactly as in 12.5.
`200` `{ "success": true, "data": { "esewaStatus": "COMPLETE", "alreadyProcessed": false, "order": { /* same summary as 12.5 */ } } }`
Non-complete → `200` with `esewaStatus` set (e.g. `"PENDING"` / `"NOT_FOUND"`) and order unchanged (this endpoint reports, it does not error on non-complete). Errors: `404 ORDER_NOT_FOUND`, `400 INVALID_PAYMENT_METHOD`, `502 PAYMENT_GATEWAY_UNAVAILABLE`.

**v1.2 (applies to 12.5 and 12.7):**
- The order lookup by `transaction_uuid` also matches orders that were switched to COD (§10.7). A COMPLETE payment on such an order sets `paymentMethod: "eSewa"`, `isPaid: true`, `paymentStatus: "Paid"` and the `esewa.*` refs, and returns `200`.
- The winner decrements stock only if `!stockDecremented` and counts the coupon only if `!couponCounted`.

### 12.9 `GET /payments/esewa/gateway-status` — public (v1.2)
Server-side reachability probe of the origin of `ESEWA_GATEWAY_URL` (SPEC §17.7).
- Uses HTTPS `HEAD`, falling back to `GET`, with a 4 s timeout. Any HTTP response counts as reachable.
- The result is cached for 60 s. Query `refresh` (`"true"`) bypasses the cache, but the server probes at most once per 10 s.
- The probe is injectable for tests.
- The endpoint never returns an error for an unreachable gateway; it always returns `200`.

`200`
```json
{ "success": true, "data": { "reachable": false, "host": "rc-epay.esewa.com.np", "checkedAt": "2026-12-17T08:01:12.000Z", "latencyMs": null, "cached": true, "message": "Connection to rc-epay.esewa.com.np timed out after 4000 ms" } }
```
When reachable: `"reachable": true`, `"latencyMs": 312`, `"message": "eSewa gateway is reachable"`. If the client can't get a 2xx from this endpoint, it treats the gateway as unknown and offers "Continue to eSewa anyway".

### 12.8 Sequence summary

```
Client                      Server                               eSewa
  │ POST /orders (eSewa) ───►│ validate, price, create order       │
  │◄── 201 {order,payment} ──│ (transaction_uuid + signature)      │
  │ auto-submit hidden form ─┼────────────────────────────────────►│ (user pays)
  │◄──────────── 302 success_url?data=<base64> ────────────────────│
  │ POST /payments/esewa/verify {data} ──►│ decode, verify sig,     │
  │                                       │ amount, GET status ────►│
  │                                       │◄──── {status:COMPLETE} ─│
  │                                       │ atomic isPaid flip,     │
  │                                       │ stock−, coupon+, email  │
  │◄── 200 {order paid} ──────────────────│                         │
  │ → /order-confirmation/:id
Failure: eSewa → failure_url?orderId=… → POST /payments/esewa/failure → "Try again" → POST /payments/esewa/initiate (new uuid)
Expiry: server job every 5 min cancels unpaid online orders past `expiresAt`. Before that, the same job asks Stripe about open card sessions, so a customer who paid but never returned still gets a paid order.
```

---

## 12A. Payments — Khalti KPG-2 Web Checkout — `/api/payments/khalti` (v1.3)

Business rules: SPEC §18. This integration is real (sandbox), and there is no simulator.

### 12A.1 Environment and the Khalti calls the server makes
| Var | Dev value |
|---|---|
| `KHALTI_SECRET_KEY` | Khalti's published sandbox sample key, in `server/.env` only. `.env.example` has an empty value and a comment pointing to test-admin.khalti.com |
| `KHALTI_BASE_URL` | `https://dev.khalti.com/api/v2/` (prod: `https://khalti.com/api/v2/`) |

All calls use the header `Authorization: Key ${KHALTI_SECRET_KEY}` and a 10 s timeout, through an injectable client.

**Initiate:** `POST ${KHALTI_BASE_URL}epayment/initiate/`
```json
{
  "return_url": "http://localhost:5173/payment/khalti/return",
  "website_url": "http://localhost:5173/",
  "amount": 198100,
  "purchase_order_id": "BK-261216-7QK2M-K1",
  "purchase_order_name": "Artisan Bakery order BK-261216-7QK2M",
  "customer_info": { "name": "Sita Sharma", "email": "sita@bakery.com", "phone": "9841234567" },
  "amount_breakdown": [
    { "label": "Goods (after discount)", "amount": 162000 },
    { "label": "VAT 13%", "amount": 21100 },
    { "label": "Delivery", "amount": 15000 }
  ],
  "merchant_order_id": "6760e0000000000000000001"
}
```
- Amounts are in paisa: `amount = total × 100`, and `amount_breakdown` must sum to `amount`. Zero lines are omitted.
- Goods = `taxableAmount`, or `taxableAmount − tax` when `pricesIncludeTax`.
- Success response: `{ "pidx": "HT6o6PEZRWFJ5ygavzHWd5", "payment_url": "https://test-pay.khalti.com/?pidx=HT6o6PEZRWFJ5ygavzHWd5", "expires_at": "2026-12-17T15:00:00+05:45", "expires_in": 1800 }`.
- Khalti errors: `400 { "<field>": ["msg"], "error_key": "validation_error" }`, `401 { "detail": "Invalid token." }`. Both map to our `PAYMENT_GATEWAY_UNAVAILABLE` (logged server-side).

**Lookup:** `POST ${KHALTI_BASE_URL}epayment/lookup/` with `{ "pidx": "…" }`
- Response: `{ "pidx": "…", "total_amount": 198100, "status": "Completed", "transaction_id": "GFq9PFS7b2iYvL8Lir9oXe", "fee": 0, "refunded": false }`.
- `status` ∈ `Completed`, `Pending`, `Initiated`, `Refunded`, `Expired`, `User canceled`, `Partially Refunded`.
- `Expired` and `User canceled` may arrive with **HTTP 400** and this same body. Parse them as statuses.
- `400 { "detail": "Not found." }` means an unknown pidx, which we treat as a gateway error (502).

**Return redirect:** Khalti sends the browser to `GET ${CLIENT_URL}/payment/khalti/return?pidx=…&status=Completed|Pending|User canceled&transaction_id=…&tidx=…&amount=…&total_amount=…&mobile=…&purchase_order_id=…&purchase_order_name=…`. These query values are **untrusted**. The page sends only `pidx` to §12A.3.

### 12A.2 `POST /payments/khalti/initiate` — customer (owner)
Used for retries ("Pay now" on the order page, `/payment/khalti/pay/:orderId`, or Retry on the unavailable panel). The first attempt runs inside `POST /orders`.
Body: `{ "orderId": "6760e0000000000000000001" }`

Preconditions, checked in order:

| Condition | Error |
|---|---|
| order exists & belongs to user | `404 ORDER_NOT_FOUND` |
| `paymentMethod === "Khalti"` | `400 INVALID_PAYMENT_METHOD` |
| `isPaid === false` | `409 ORDER_ALREADY_PAID` |
| `status === "Pending"` | `409 ORDER_NOT_PAYABLE` |
| `expiresAt > now` | `410 ORDER_EXPIRED` |
| `settings.khaltiEnabled` | `400 PAYMENT_METHOD_UNAVAILABLE` |
| Khalti initiate succeeds | `502 PAYMENT_GATEWAY_UNAVAILABLE` (order unchanged) |

Effects:
- `khalti.attempt += 1`, with a new `purchase_order_id` `${orderNumber}-K${attempt}`.
- Set `khalti.pidx`, `paymentUrl` and `expiresAt`, and push to `khalti.attempts`.
- `paymentStatus` goes from `Failed` back to `Pending`. `order.expiresAt` is **not** extended.

`200`
```json
{ "success": true, "data": { "payment": { "method": "Khalti", "paymentUrl": "https://test-pay.khalti.com/?pidx=Nb3Xk…", "pidx": "Nb3Xk…", "expiresAt": "2026-12-17T09:40:00.000Z" } } }
```

### 12A.3 `POST /payments/khalti/verify` — public (no auth)
Called by `/payment/khalti/return` and by "Check again". The server-side lookup with our secret key is the proof.
Body: `{ "pidx": "HT6o6PEZRWFJ5ygavzHWd5" }`, a string of 1–64 chars matching `^[A-Za-z0-9_-]+$`.

Order lookup is by `khalti.pidx` or `khalti.attempts.pidx`; none → `404 ORDER_NOT_FOUND`. In every response below, `order` is the same summary as eSewa §12.5: `{ _id, orderNumber, status, paymentMethod, paymentStatus, isPaid, paidAt, total }`.

| Case | HTTP | Body `data` / error |
|---|---|---|
| Order already paid (checked **before** lookup; no Khalti call) | `200` | `{ "alreadyProcessed": true, "order": { … } }` |
| Lookup `Completed` and amount matches → atomic claim (stock if `!stockDecremented`, coupon if `!couponCounted`, record `transactionId` / `mobile` / `lookupStatus`, history, email) | `200` | `{ "alreadyProcessed": false, "order": { …, "paymentStatus": "Paid", "isPaid": true } }`. A lost race gives `alreadyProcessed: true` |
| `Completed` on an order switched to COD | `200` | Order flipped back to `paymentMethod: "Khalti"`, Paid, with no second stock or coupon claim |
| `Completed`, amount ≠ `total × 100` | `400` | `PAYMENT_AMOUNT_MISMATCH`, not marked paid, logged at error level |
| `Completed` but order is `Cancelled` (expired or cancelled) | `409` | `ORDER_EXPIRED`. Order now `isPaid: true`, `paymentStatus: "Refund Due"`, still `Cancelled` |
| `User canceled` / `Expired` | `402` | `PAYMENT_NOT_COMPLETE`, `details: [{ "field": "status", "orderId": "6760e0000000000000000001", "khaltiStatus": "User canceled", "canPay": true, "message": "Payment was cancelled" }]`. `paymentStatus` set to `Failed` |
| `Pending` / `Initiated` | `202` | `{ "khaltiStatus": "Pending", "message": "Payment is still processing" }` (`success: true`) |
| `Refunded` / `Partially Refunded` | `409` | `PAYMENT_REFUNDED`, `details: [{ "field": "status", "khaltiStatus": "Refunded" }]` |
| Lookup transport failure, timeout, 5xx, 401, or `{ detail: "Not found." }` | `502` | `PAYMENT_GATEWAY_UNAVAILABLE`, order unchanged |

`200` example:
```json
{ "success": true, "message": "Payment verified", "data": { "alreadyProcessed": false, "order": { "_id": "6760e0000000000000000001", "orderNumber": "BK-261216-7QK2M", "status": "Pending", "paymentMethod": "Khalti", "paymentStatus": "Paid", "isPaid": true, "paidAt": "2026-12-17T08:52:10.000Z", "total": 1981 } } }
```

### 12A.4 Sequence
```
Client                     Server                                   Khalti
POST /orders (Khalti) ───► create order (no stock) ─ initiate ─────► /epayment/initiate/
◄── 201 {payment.paymentUrl | paymentUrl:null+error} ◄── pidx ──────
window.location.assign(paymentUrl) ─────────────────────────────────► test-pay.khalti.com (user pays)
◄────────── 302 /payment/khalti/return?pidx=…&status=… ──────────────
POST /payments/khalti/verify {pidx} ─► lookup ──────────────────────► /epayment/lookup/
                                      ◄── {status, total_amount} ───
                                      Completed+amount → claim, stock−, coupon+, email
◄── 200 | 202 | 402 | 409 | 400 | 502
```

---

## 12B. Payments — Stripe Checkout (test mode) — `/api/payments/stripe` (v1.5)

Mirrors Khalti (§12A). Business rules: SPEC §20.

### 12B.1 Environment and the hosted session
| Var | Notes |
|---|---|
| `STRIPE_SECRET_KEY` | server only, default empty; never sent to the client or logged. Empty → Stripe unavailable. `sk_test_` / `rk_test_` → test mode |

The server creates a Checkout Session (`mode: "payment"`, `allowed_payment_method_types: ["card"]`, adaptive pricing off, one line item, quantity 1, currency `npr`, `unit_amount = total × 100`, `customer_email`, `client_reference_id` = order id, metadata `{ orderId, orderNumber }`, idempotency key `<orderNumber>-S<n>`, `expires_at = max(order.expiresAt, now + 31 min)`). `success_url` = `${CLIENT_URL}/payment/stripe/return?session_id={CHECKOUT_SESSION_ID}&order=<orderId>`; `cancel_url` = `${CLIENT_URL}/payment/stripe/return?cancelled=1&order=<orderId>`.

### 12B.2 Placing a Stripe order — `POST /orders` with `paymentMethod: "Stripe"` (§10.2)
Same shape as the Khalti response: `201` with `data.payment = { "method": "Stripe", "paymentUrl": "https://checkout.stripe.com/c/pay/cs_test_…", "sessionId": "cs_test_…", "expiresAt": "…" }`. If the gateway fails the order is kept and `paymentUrl` is `null` with an error, as for Khalti.

### 12B.3 `POST /payments/stripe/initiate` — customer (owner)
Body `{ "orderId": "…" }`. Checks and errors as Khalti initiate (§12A.2). If the current session is still open, the same `paymentUrl` is returned; if it turns out to be paid, the order is finalized and `200` `{ "alreadyPaid": true, "order": { … } }` is returned; otherwise a new session is created (attempt n+1).
`200` `{ "success": true, "data": { "paymentUrl": "…", "sessionId": "cs_test_…", "expiresAt": "…", "order": { … } } }`

### 12B.4 `POST /payments/stripe/verify` — public (no auth)
Body `{ "sessionId": "cs_test_…" }`, `^cs_(test|live)_[A-Za-z0-9]+$`, max 255. Order lookup by `stripe.sessionId` or `stripe.attempts.sessionId`; none → `404 ORDER_NOT_FOUND`. The server retrieves the session from Stripe and trusts only that. `order` is the same limited summary as §12A.3. Works while Stripe is disabled in settings, as long as the key exists.

| Case | HTTP | Body `data` / error |
|---|---|---|
| Order already paid (no Stripe call) | `200` | `{ "alreadyProcessed": true, "order": { … } }` |
| `status: complete`, `payment_status: paid`, currency `npr`, `amount_total === total × 100`, session `orderId` matches → idempotent finalize (stock and coupon once; late payment → Refund Due; after switch-to-COD as Khalti) | `200` | `{ "alreadyProcessed": false, "order": { … } }` |
| Paid but amount, currency or order mismatch | `400` | `PAYMENT_AMOUNT_MISMATCH`, never marked paid |
| `open` | `402` | `PAYMENT_NOT_COMPLETE`, `details[0] = { orderId, stripeStatus, canPay }` |
| `expired` | `402` | `PAYMENT_NOT_COMPLETE`, `paymentStatus: "Failed"` |
| Stripe transport error | `502` | `PAYMENT_GATEWAY_UNAVAILABLE` |

---

## 13. Admin — `/api/admin` (all: `protect, authorize('admin')`)

### 13.1 `GET /admin/stats` — dashboard
Query: `range` = `7d` (default) | `30d`.
`200`
```json
{
  "success": true,
  "data": {
    "range": "7d",
    "kpis": {
      "totalRevenue": 184500,
      "rangeRevenue": 42300,
      "totalOrders": 128,
      "rangeOrders": 31,
      "paidOrders": 110,
      "averageOrderValue": 1677,
      "lowStockCount": 3,
      "pendingOrders": 6
    },
    "revenueSeries": [
      { "date": "2026-12-10", "revenue": 5200, "orders": 4 },
      { "date": "2026-12-16", "revenue": 7900, "orders": 6 }
    ],
    "statusBreakdown": { "Pending": 6, "Confirmed": 4, "Baking": 2, "Out for Delivery": 1, "Ready for Pickup": 1, "Delivered": 105, "Cancelled": 9 },
    "paymentBreakdown": { "eSewa": 70, "Khalti": 0, "COD": 58 },
    "topProducts": [ { "_id": "…", "name": "Butter Croissant", "slug": "butter-croissant", "primaryImage": "https://…", "soldCount": 320 } ],
    "lowStock": [ { "_id": "…", "name": "Red Velvet Cake", "slug": "red-velvet-cake", "stock": 2, "primaryImage": "https://…" } ],
    "recentOrders": [ /* OrderSummary (with customer), latest 8 */ ]
  }
}
```
Definitions: SPEC US-D1. `revenueSeries` has exactly 7 or 30 entries (oldest → newest, Kathmandu days, zero-filled).

### 13.2 `GET /admin/products`
Query: `page`, `limit` (≤ 100, default 20), `search`, `category` (id or slug), `status` (`active` | `inactive` | `archived` | `all`, default `all`; v1.2: `all`, `active` and `inactive` **exclude** archived products), `lowStock` (`"true"` → `stock <= settings.lowStockThreshold`, non-archived only), `featured` (`"true"`), `sort` (`newest` default | `name` | `stock_asc` | `best_selling` | `price_asc`).
`200` paginated `Product[]` (full detail shape incl. inactive).

### 13.3 `GET /admin/categories`
All categories incl. inactive with `productCount` (all products). `200` `{ "success": true, "data": [ /* Category */ ] }`

### 13.4 `GET /admin/orders`
Query:

| Param | Rules |
|---|---|
| `page`, `limit` | limit ≤ 100, default 20 |
| `status` | OrderStatus (exact string, URL-encoded e.g. `Out%20for%20Delivery`) |
| `paymentMethod` | `eSewa` \| `Khalti` \| `COD` (v1.3) |
| `paymentStatus` | PaymentStatus |
| `fulfillmentType` | `delivery` \| `pickup` |
| `dateField` | `scheduledDate` (default) \| `createdAt` |
| `dateFrom`, `dateTo` | `YYYY-MM-DD`, inclusive, Kathmandu days |
| `hasInscription` | `"true"` |
| `search` | order number (prefix, case-insensitive) or customer email (contains) |
| `sort` | `newest` (default) \| `oldest` \| `scheduled` (scheduledDate asc, timeSlot asc) \| `total_desc` |

`200`
```json
{
  "success": true,
  "data": [ /* OrderSummary with customer, plus "inscriptions": ["Happy Birthday Aama!"] */ ],
  "meta": {
    "pagination": { "page": 1, "limit": 20, "total": 31, "totalPages": 2, "hasNextPage": true, "hasPrevPage": false },
    "statusCounts": { "all": 128, "Pending": 6, "Confirmed": 4, "Baking": 2, "Out for Delivery": 1, "Ready for Pickup": 1, "Delivered": 105, "Cancelled": 9 }
  }
}
```
`statusCounts` ignore the `status` filter but respect the others (for tab badges). Unpaid eSewa orders in `Pending` are included (admin sees `paymentStatus`). Order detail: `GET /orders/:id` (admin sees all fields).

### 13.5 `PATCH /admin/orders/:id/status`
Body: `{ "status": "Baking", "note": "In the oven" }` (`status` ∈ OrderStatus; `note` ≤ 300 optional; for `Cancelled`, `note` is stored as `cancelReason`).
Rules: SPEC §9 transitions. Errors: `404 ORDER_NOT_FOUND`, `409 INVALID_STATUS_TRANSITION` (`details: [{ "field": "status", "message": "Cannot change from Delivered to Baking", "allowed": [] }]`), `409 PAYMENT_REQUIRED` (confirm unpaid eSewa).
`200` `{ …, "message": "Order status updated to Baking", "data": { "order": { /* Order */ } } }` — sends status email.

### 13.6 `PATCH /admin/orders/:id/mark-paid`
COD only; not `Cancelled`; not already paid. Sets `isPaid: true`, `paidAt`, `paymentStatus: "Paid"`, history note "COD payment received" (status unchanged).
`200` `{ …, "message": "Order marked as paid", "data": { "order": { … } } }`
Errors: `400 INVALID_PAYMENT_METHOD`, `409 ORDER_ALREADY_PAID`, `409 ORDER_NOT_PAYABLE` (cancelled), `404`.

### 13.7 `PATCH /admin/orders/:id/mark-refunded`
Only when `paymentStatus === "Refund Due"`. Body: `{ "note": "Refunded via eSewa merchant portal, ref R123" }` (optional ≤ 300). Sets `paymentStatus: "Refunded"`, `refundedAt`.
`200` `{ …, "message": "Order marked as refunded", "data": { "order": { … } } }`. Errors: `409 REFUND_NOT_DUE`, `404`.

### 13.8 `GET /admin/customers`
Query: `page`, `limit` (≤ 100, default 20), `search` (name/email contains), `sort` (`newest` default | `total_spent` | `order_count`).
`200`
```json
{
  "success": true,
  "data": [
    { "_id": "…", "name": "Sita Sharma", "email": "sita@bakery.com", "phone": "9841234567", "createdAt": "…", "orderCount": 7, "totalSpent": 12450, "lastOrderAt": "2026-12-15T11:00:00.000Z" }
  ],
  "meta": { "pagination": { … } }
}
```
(Only `role: customer`. `orderCount` excludes auto-expired unpaid eSewa orders; `totalSpent` = Σ total where `paymentStatus === "Paid"`.)

### 13.9 `GET /admin/customers/:id`
`200` `{ "success": true, "data": { "customer": { /* User without wishlist */, "orderCount": 7, "totalSpent": 12450 }, "recentOrders": [ /* OrderSummary, latest 10 */ ] } }`. Errors: `404 USER_NOT_FOUND`.

### 13.10 `GET /admin/reviews`
Query: `page`, `limit` (≤ 100, default 20), `product` (id), `rating` (1–5), `visibility` (`visible` | `hidden` | `all`, default `all`), `search` (comment/title contains).
`200` paginated `Review[]` with `user: { _id, name, email }` and `product: { _id, name, slug, primaryImage }`.

### 13.11 `PATCH /admin/reviews/:id/visibility`
Body: `{ "isHidden": true }`. Recalculates product rating.
`200` `{ …, "message": "Review hidden", "data": { "review": { … } } }`. Errors: `404 REVIEW_NOT_FOUND`.

### 13.12 `DELETE /admin/reviews/:id`
Same effect as §11.5 for admins (alias, for UI clarity). `200` `{ "success": true, "message": "Review deleted", "data": null }`

---

### 13.13 `GET /admin/settings` (v1.2)
**v1.4/v1.5:** `esewaEnabled` and `stripeEnabled` are effective values, and `esewaAvailable`, `stripeAvailable`, `stripeTestMode` are included, as in §3A.1.
`200` `{ "success": true, "data": { "settings": { /* every §3A.1 field plus "lowStockThreshold": 5, "slotCapacity": 10, "updatedBy": { "_id": "…", "name": "Bakery Admin" } | null, "createdAt": "…" */ }, "timeZone": "Asia/Kathmandu", "limits": { /* as §3A.1 */ } } }`

### 13.14 `PUT /admin/settings` (v1.2)
v1.4/v1.5: while `esewaAvailable` is false, `esewaEnabled` in the body is ignored (likewise `stripeEnabled` while `stripeAvailable` is false) (so an admin form echoing the effective `false` cannot overwrite the stored value). The "at least one payment method" rule is checked on effective values.
**Partial update.** The body may contain any subset of the editable fields. Nested objects (`contact`, `social`, `announcement`, `seasonalBanner`) are merged key by key, and arrays are replaced whole. The server merges the body with the current document, validates the **merged** result, and saves it. Unknown keys and `key`, `_id`, `updatedBy`, `createdAt`, `updatedAt` are stripped.

zod rules (SPEC §17.2):

| Field | Rule |
|---|---|
| `deliveryEnabled`, `pickupEnabled`, `esewaEnabled`, `khaltiEnabled`, `codEnabled`, `pricesIncludeTax` | boolean; at least one of delivery/pickup and at least one of eSewa/Khalti/Stripe/COD must be true (on the merged result, using effective values for eSewa and Stripe) (v1.3, v1.5). `stripeEnabled` is also a boolean |
| `deliveryFee` | int 0–5000 |
| `freeDeliveryThreshold` | int 0–100000 or `null` (never free) |
| `minDeliveryOrder` | int 0–100000 |
| `taxRate` | number 0–0.5, ≤ 4 decimals |
| `serviceableCities` | array 0–20 of trimmed strings 2–40 chars, unique case-insensitively; ≥ 1 when delivery is enabled |
| `defaultLeadTimeHours` | int 0–168 |
| `minPrepHours` | int 0–72 |
| `bookingWindowDays` | int 1–60 |
| `deliverySlots`, `pickupSlots` | array 1–12 of `^([01]\d\|2[0-3]):[0-5]\d-([01]\d\|2[0-3]):[0-5]\d$`; start < end; ≥ 30 min; unique; non-overlapping after sort (server stores sorted) |
| `slotCapacity` | int 1–500 |
| `lowStockThreshold` | int 0–1000 |
| `inscriptionMaxLength` | int 10–120 |
| `customerCancellableStatuses` | array (0–2, unique) of `Pending` \| `Confirmed` |
| `onlinePaymentWindowMinutes` | int 10–120 (v1.3 rename; applies to eSewa and Khalti; the old key `esewaPaymentWindowMinutes` is accepted as a deprecated alias mapped to this field; if both are sent, `onlinePaymentWindowMinutes` wins; responses only ever contain the new key) |
| `storeName` | 2–60 |
| `pickupAddress` | 5–200 |
| `storeHoursText` | ≤ 120 |
| `contact.phone`, `contact.whatsapp` | `''` or `^\+?[0-9 -]{7,20}$` |
| `contact.email` | `''` or valid email |
| `social.instagram/facebook/tiktok` | `''` or `https://` URL ≤ 300 |
| `announcement` | `{ enabled: bool, text ≤ 160 (≥ 3 if enabled), linkUrl: '' \| "/…" \| https URL, linkLabel ≤ 40 (required if linkUrl) }` |
| `seasonalBanner` | `{ enabled: bool, eyebrow ≤ 40, title ≤ 80 (required if enabled), body ≤ 300, couponCode '' \| ^[A-Z0-9]{3,20}$ (uppercased), ctaLabel ≤ 30, ctaUrl '' \| "/…" \| https URL }` |

Example body: `{ "freeDeliveryThreshold": 2500, "deliverySlots": ["10:00-12:00", "14:00-16:00"], "announcement": { "enabled": true, "text": "Christmas cakes — order 48h ahead", "linkUrl": "/shop?category=seasonal-specials", "linkLabel": "Shop now" } }`
`200` `{ "success": true, "message": "Store settings saved", "data": { /* same shape as 13.13 */ } }`. Saving invalidates the settings cache immediately. Existing orders are never changed.
Errors: `400 VALIDATION_ERROR`, with `details[].field` as a dotted path, e.g. `deliverySlots.1` with message "Overlaps 10:00-12:00", or `pickupEnabled` with message "Enable delivery or pickup". Also `401` and `403`.

---

## 14. Error code catalogue

**v1.5 additions:** no new codes. Stripe reuses `PAYMENT_NOT_COMPLETE` (402, `details[0]` = `{ orderId, stripeStatus, canPay }`), `PAYMENT_AMOUNT_MISMATCH` (amount, currency or order mismatch), `PAYMENT_GATEWAY_UNAVAILABLE` (502), `ORDER_NOT_FOUND`, `ORDER_EXPIRED`, `INVALID_PAYMENT_METHOD`, and the "method disabled" refusal used for eSewa/Khalti.

**v1.4 additions:**

| HTTP | `error.code` | When |
|---|---|---|
| 400 | `VERIFY_TOKEN_INVALID` | `POST /auth/verify-email/:token` with a bad, expired or used token |

Re-used: `429 RATE_LIMITED` from `/auth/resend-verification` within 60 s of the previous link. When eSewa is unavailable, eSewa orders and `/payments/esewa/initiate` are refused exactly as when the admin toggle is off.

**v1.3 additions (Khalti):**

| HTTP | `error.code` | When |
|---|---|---|
| 402 | `PAYMENT_NOT_COMPLETE` | (existing eSewa code, now also used for Khalti) Khalti lookup `User canceled` / `Expired` (`details[0]` = `{ orderId, khaltiStatus, canPay }`). There is no separate `PAYMENT_NOT_COMPLETE` code |
| 409 | `PAYMENT_REFUNDED` | Khalti lookup `Refunded` / `Partially Refunded` |
| 400 | `PAYMENT_AMOUNT_MISMATCH` | (existing code, now also used for Khalti) lookup `total_amount` ≠ `order.pricing.total × 100` |
| 202 | *(not an error)* | Khalti verify while lookup is `Pending` / `Initiated`: `success: true`, `data.khaltiStatus` |

**v1.2 additions:**

| HTTP | `error.code` | When |
|---|---|---|
| 409 | `CATEGORY_HAS_PRODUCTS` | category delete while products, including archived ones, reference it (`details[0].count`, `archivedCount`). **Replaces `CATEGORY_IN_USE`** |
| 409 | `PRODUCT_NOT_ARCHIVED` | restore on a non-archived product |
| 400 | `FULFILLMENT_UNAVAILABLE` | delivery or pickup is disabled in settings (order placement, slots) |
| 400 | `PAYMENT_METHOD_UNAVAILABLE` | eSewa or COD is disabled (order placement, initiate, switch-to-COD) |
| 400 | `CITY_NOT_SERVICEABLE` | delivery address city not in `serviceableCities` at checkout |

Changed in v1.2: an empty or whitespace coupon code is now `400 VALIDATION_ERROR`; `COUPON_NOT_FOUND` on apply/validate is always **400**.


| HTTP | `error.code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | zod / Mongoose validation failed |
| 400 | `INVALID_JSON` | malformed JSON body |
| 400 | `INVALID_ID` | malformed ObjectId (CastError) |
| 401 | `UNAUTHORIZED` | no auth cookie |
| 401 | `TOKEN_INVALID` | bad/expired JWT, user deleted, or token issued before password change |
| 401 | `INVALID_CREDENTIALS` | wrong email/password or wrong current password |
| 403 | `FORBIDDEN` | role not allowed / not resource owner |
| 403 | `EMAIL_NOT_VERIFIED` | customer must confirm their email before placing an order |
| 404 | `ROUTE_NOT_FOUND` | unknown route |
| 404 | `USER_NOT_FOUND`, `ADDRESS_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `IMAGE_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `CART_ITEM_NOT_FOUND`, `ORDER_NOT_FOUND`, `REVIEW_NOT_FOUND`, `COUPON_NOT_FOUND`* | resource missing (*`COUPON_NOT_FOUND` is **400** when applying a code, 404 on admin `/coupons/:id`) |
| 409 | `EMAIL_TAKEN` | register with existing email |
| 409 | `DUPLICATE_KEY` | generic unique index violation |
| 409 | `CATEGORY_EXISTS`, `COUPON_EXISTS` | duplicate name/code |
| 409 | `CATEGORY_HAS_PRODUCTS` (was `CATEGORY_IN_USE`), `COUPON_IN_USE` | delete blocked |
| 400 | `RESET_TOKEN_INVALID` | bad/expired reset token |
| 400 | `ADDRESS_LIMIT`, `WISHLIST_LIMIT`, `CART_LINE_LIMIT`, `IMAGE_LIMIT`, `MAX_QUANTITY_EXCEEDED` | limits |
| 400 | `VARIANT_NOT_FOUND`, `INVALID_OPTION`, `INSCRIPTION_NOT_ALLOWED` | cart line semantics |
| 409 | `INSUFFICIENT_STOCK` | not enough stock |
| 400 | `EMPTY_CART` | cart empty |
| 409 | `CART_CHANGED` | cart contained unavailable items at checkout |
| 400 | `COUPON_INACTIVE`, `COUPON_NOT_STARTED`, `COUPON_EXPIRED`, `COUPON_USAGE_LIMIT`, `COUPON_MIN_ORDER` | coupon invalid |
| 400 | `MIN_ORDER_NOT_MET` | delivery below Rs. 500 |
| 400 | `DATE_OUT_OF_RANGE` | date before today or > today+14 |
| 400 | `LEAD_TIME_VIOLATION` | slot earlier than cart lead time allows |
| 409 | `SLOT_UNAVAILABLE` | slot full |
| 409 | `ORDER_NOT_CANCELLABLE` | customer cancel when not Pending |
| 409 | `INVALID_STATUS_TRANSITION` | disallowed status change |
| 409 | `PAYMENT_REQUIRED` | confirming unpaid eSewa order |
| 400 | `INVALID_PAYMENT_METHOD` | eSewa op on COD order or vice-versa |
| 409 | `ORDER_ALREADY_PAID`, `ORDER_NOT_PAYABLE`, `REFUND_NOT_DUE` | payment state conflicts |
| 410 | `ORDER_EXPIRED` | `/payments/esewa/initiate`, `/payments/khalti/initiate` (v1.3) or `/orders/:id/switch-to-cod` on an order whose 30-min payment window passed |
| 409 | `ORDER_EXPIRED` | `/payments/esewa/verify` or `/status` found a COMPLETE payment for an already auto-cancelled order (marked `Refund Due`) |
| 413 | `PAYLOAD_TOO_LARGE` | JSON body larger than 100 kB |
| 400 | `PAYMENT_PAYLOAD_INVALID` | eSewa `data` undecodable / missing fields |
| 400 | `PAYMENT_SIGNATURE_INVALID` | HMAC mismatch or wrong product_code |
| 400 | `PAYMENT_AMOUNT_MISMATCH` | paid amount ≠ order total |
| 402 | `PAYMENT_NOT_COMPLETE` | eSewa status not `COMPLETE`; Khalti lookup `User canceled` / `Expired` (v1.3) |
| 502 | `PAYMENT_GATEWAY_UNAVAILABLE` | status-check call failed |
| 403 | `REVIEW_NOT_ELIGIBLE` | not a verified buyer |
| 409 | `REVIEW_EXISTS` | second review on same product |
| 400 | `NO_FILES`, `TOO_MANY_FILES` | upload count |
| 413 | `FILE_TOO_LARGE` | > 5 MB |
| 415 | `UNSUPPORTED_FILE_TYPE` | not JPEG/PNG/WEBP |
| 502 | `UPLOAD_FAILED` | Cloudinary error |
| 429 | `RATE_LIMITED` | rate limit exceeded |
| 500 | `INTERNAL_ERROR` | unexpected |

---

## 15. Endpoint index

| Method | Path | Access |
|---|---|---|
| GET | `/health` | public |
| GET | `/settings` | public (v1.2) |
| POST | `/auth/register` | public (auth limiter) |
| POST | `/auth/login` | public (auth limiter) |
| POST | `/auth/logout` | public |
| GET | `/auth/me` | customer |
| PATCH | `/auth/me` | customer |
| PATCH | `/auth/me/password` | customer |
| POST | `/auth/forgot-password` | public (auth limiter) |
| POST | `/auth/reset-password/:token` | public (auth limiter) |
| POST | `/auth/verify-email/:token` | public (auth limiter) (v1.4) |
| POST | `/auth/resend-verification` | customer (auth limiter) (v1.4) |
| GET | `/auth/addresses` | customer |
| POST | `/auth/addresses` | customer |
| PATCH | `/auth/addresses/:addressId` | customer |
| DELETE | `/auth/addresses/:addressId` | customer |
| GET | `/products` | public |
| GET | `/products/:idOrSlug` | optional |
| POST | `/products` | admin |
| PATCH | `/products/:id` | admin |
| DELETE | `/products/:id` | admin |
| POST | `/products/:id/images` | admin (multipart `images`) |
| DELETE | `/products/:id/images/:imageId` | admin |
| PATCH | `/products/:id/images/order` | admin |
| PATCH | `/products/:id/stock` | admin |
| PATCH | `/products/:id/toggles` | admin |
| PATCH | `/products/:id/restore` | admin (v1.2) |
| GET | `/categories` | public |
| GET | `/categories/:idOrSlug` | optional |
| POST | `/categories` | admin |
| PATCH | `/categories/:id` | admin |
| PUT | `/categories/:id/image` | admin (multipart `image`) |
| DELETE | `/categories/:id` | admin |
| GET | `/cart` | customer |
| POST | `/cart/items` | customer |
| PATCH | `/cart/items/:itemId` | customer |
| DELETE | `/cart/items/:itemId` | customer |
| DELETE | `/cart` | customer |
| POST | `/cart/coupon` | customer |
| DELETE | `/cart/coupon` | customer |
| POST | `/cart/merge` | customer |
| POST | `/cart/quote` | public |
| GET | `/wishlist` | customer |
| POST | `/wishlist/:productId` | customer |
| DELETE | `/wishlist/:productId` | customer |
| POST | `/coupons/validate` | customer |
| GET | `/coupons` | admin |
| POST | `/coupons` | admin |
| PATCH | `/coupons/:id` | admin |
| DELETE | `/coupons/:id` | admin |
| GET | `/orders/slots` | customer |
| POST | `/orders` | customer |
| GET | `/orders/my` | customer |
| GET | `/orders/:id` | customer (owner) / admin |
| PATCH | `/orders/:id/cancel` | customer (owner) |
| POST | `/orders/:id/reorder` | customer (owner) |
| POST | `/orders/:id/switch-to-cod` | customer (owner) (v1.2) |
| GET | `/reviews/product/:productId` | public |
| GET | `/reviews/eligibility/:productId` | customer |
| POST | `/reviews` | customer |
| PATCH | `/reviews/:id` | customer (author) |
| DELETE | `/reviews/:id` | customer (author) / admin |
| POST | `/payments/esewa/initiate` | customer (owner) |
| POST | `/payments/esewa/verify` | optional |
| POST | `/payments/esewa/failure` | customer (owner) |
| POST | `/payments/esewa/status/:orderId` | customer (owner) / admin |
| GET | `/payments/esewa/gateway-status` | public (v1.2) |
| POST | `/payments/khalti/initiate` | customer (owner) (v1.3) |
| POST | `/payments/khalti/verify` | public (v1.3) |
| POST | `/payments/stripe/initiate` | customer (owner) (v1.5) |
| POST | `/payments/stripe/verify` | public (v1.5) |
| GET | `/admin/stats` | admin |
| GET | `/admin/products` | admin |
| GET | `/admin/categories` | admin |
| GET | `/admin/orders` | admin |
| PATCH | `/admin/orders/:id/status` | admin |
| PATCH | `/admin/orders/:id/mark-paid` | admin |
| PATCH | `/admin/orders/:id/mark-refunded` | admin |
| GET | `/admin/customers` | admin |
| GET | `/admin/customers/:id` | admin |
| GET | `/admin/reviews` | admin |
| PATCH | `/admin/reviews/:id/visibility` | admin |
| DELETE | `/admin/reviews/:id` | admin |
| GET | `/admin/settings` | admin (v1.2) |
| PUT | `/admin/settings` | admin (v1.2) |

**Route ordering note (Express):** register `/orders/slots` and `/orders/my` **before** `/orders/:id`; `/reviews/product/:productId` and `/reviews/eligibility/:productId` before `/reviews/:id`; `/products/:id/images/order` before `/products/:id/images/:imageId`.

**RBAC test matrix:** every `/admin/*` route and every admin-only route in §§5, 6, 9 → anonymous `401`, customer `403`, admin `2xx/4xx-business`.
