# Artisan Bakery — Product Specification (SPEC.md)

> Version 1.5 · 2026-12-22 (1.5: Stripe Checkout in test mode as a third online payment method — see §20. 1.4: email verification at signup, order-email and eSewa switches — see §19, which overrides earlier sections where they conflict. 1.3: Khalti KPG-2 as second online payment method — see §18, which overrides earlier sections where they conflict; 1.1: review fixes folded in; 1.2: StoreSettings, eSewa gateway fallback, deletion/identity/kitchen-slip decisions — see §17, which **overrides** §§3, 6, 7, 8, 12 wherever they conflict)
> Companion document: [`API_CONTRACT.md`](./API_CONTRACT.md) (single source of truth for HTTP shapes).
> Fixed stack (MongoDB + Mongoose, Express 5, React + Vite + Tailwind, eSewa ePay v2, Cloudinary, Nodemailer/Mailtrap, Jest + Supertest).
> Currency: **NPR (Rs.)** everywhere. Time zone: **Asia/Kathmandu (UTC+05:45, no DST)**.

---

## Table of contents

1. Scope (MVP vs later)
2. Personas
3. Global business constants
4. Customer features & user stories
5. Admin features & user stories
6. Pricing rules (subtotal, coupon, tax, delivery fee, rounding)
7. Fulfilment rules (lead time, dates, time slots, delivery zone)
8. Inventory & stock-decrement rules
9. Order state machine
10. Payment state machine & eSewa rules
11. Email notifications
12. Mongoose schemas (all models)
13. Non-functional & security requirements
14. Frontend routes
15. Seed data requirements
16. Open Questions (with chosen defaults)

---

## 1. Scope

### 1.1 MVP (this build)

| Area | In scope |
|---|---|
| Auth | Register, login, logout (HTTP-only JWT cookie), `GET /me`, profile edit, change password, forgot/reset password (emailed token), multiple saved delivery addresses |
| Catalog | 5 categories, product listing with live search, multi-filters (category, dietary tags, price range, min rating), sort (newest, price asc/desc, top-rated, best-selling), pagination, featured & seasonal flags |
| Product detail | Cloudinary gallery, weight/size variants with own NPR price, flavour / sponge / frosting selectors, cake inscription (≤ 60 chars), lead-time notice, stock badge, verified-buyer reviews |
| Cart | Guest cart in `localStorage`, server cart in MongoDB for logged-in users, merge on login, drawer + page, quantity controls, coupon, live price breakdown via server quote |
| Wishlist | Stored on `User.wishlist` |
| Checkout | Login required. Pickup vs Local Delivery, date + time slot picker obeying lead time and capacity, saved address selector, eSewa ePay v2 or Cash on Delivery |
| Orders | Confirmation email, status timeline, printable invoice (client-rendered), one-click reorder, customer cancellation only while `Pending` |
| Admin | Dashboard KPIs + 7/30-day revenue chart, products & inventory (CRUD, Cloudinary multi-image, variants, dietary tags, stock, active/featured toggles), orders (filters, inscription highlight, status updates with email, mark COD paid, mark refunded), categories CRUD, coupons CRUD/deactivate, customers list with order count & spend, review moderation |

### 1.2 Later (explicitly out of scope — do not build)

Guest checkout, add-ons with price (candles, gift box), custom cake photo upload, SMS notifications, multiple delivery zones with distance pricing, loyalty points, automated eSewa refunds (refunds are recorded manually), multi-branch inventory, variant-level stock, social login, i18n (Nepali UI).

### 1.3 Key scoping decision — no guest checkout

Guests may browse and build a cart (stored in `localStorage`), but **must log in or register at checkout**. Justification: custom cakes require a reachable customer for clarifications; order history, reorder, cancellation and review eligibility all require an account; it removes a whole class of anonymous-order abuse for COD. Registration is a single short form and the guest cart is merged automatically, so friction is minimal.

---

## 2. Personas

| Persona | Description | Goals |
|---|---|---|
| **Customer — "Sita"** | Kathmandu resident, mobile-first, orders birthday cakes and weekend breads | Find eggless/vegan options fast, pick a delivery slot, pay with eSewa, track status |
| **Customer — "Guest browser"** | Not logged in | Browse, filter, add to cart; prompted to sign in at checkout |
| **Admin — "Bakery manager"** | Runs daily production | See today's orders & inscriptions, update statuses, adjust daily stock, manage catalog & promos, see revenue |

Roles in the system: `customer` (default on register) and `admin` (only via seed/DB). No self-assignment of role.

---

## 3. Global business constants

> **v1.2:** Most values below are now **defaults** of the admin-editable `StoreSettings` singleton (§17.2). The rest stay server code constants exposed through `GET /api/settings` → `limits`. The client no longer mirrors any of them (§17.2 "Client rule"). The table below still shows the default values.

Backend must define these in one place: `server/src/config/business.js` (exported constants). Frontend mirrors the display-only ones in `client/src/config/business.js`, but the **server is authoritative** for all money and slot calculations.

| Constant | Value | Notes |
|---|---|---|
| `CURRENCY` | `"NPR"` | Display prefix `Rs.` e.g. `Rs. 1,981` |
| `TIME_ZONE` | `"Asia/Kathmandu"` | Fixed offset `+05:45` (Nepal has no DST) — a fixed-offset helper is acceptable |
| `TAX_RATE` | `0.13` | Nepal VAT 13%, applied to goods after discount; **not** applied to delivery fee |
| `DELIVERY_FEE` | `150` | Rs., flat, Local Delivery only |
| `FREE_DELIVERY_THRESHOLD` | `2000` | Rs., compared against `subtotal − discount` |
| `MIN_DELIVERY_ORDER` | `500` | Rs., minimum `subtotal − discount` for Local Delivery; pickup has no minimum |
| `DELIVERY_CITIES` | `["Kathmandu", "Lalitpur", "Bhaktapur"]` | Kathmandu Valley only |
| `MIN_PREP_HOURS` | `2` | Minimum notice for any order, even if all items have `leadTimeHours = 0` |
| `MAX_ADVANCE_DAYS` | `14` | Latest selectable date = today (Kathmandu) + 14 days |
| `DELIVERY_SLOTS` | `["10:00-12:00","12:00-14:00","14:00-16:00","16:00-18:00","18:00-20:00"]` | |
| `PICKUP_SLOTS` | `["08:00-10:00","10:00-12:00","12:00-14:00","14:00-16:00","16:00-18:00","18:00-20:00"]` | |
| `SLOT_CAPACITY` | `10` | Max non-cancelled orders per (`scheduledDate`, `timeSlot`, `fulfillmentType`) |
| `MAX_LINE_QTY` | `20` | Max quantity per cart line |
| `MAX_CART_LINES` | `30` | |
| `LOW_STOCK_THRESHOLD` | `5` | `stock <= 5` → low-stock alert |
| `INSCRIPTION_MAX` | `60` | Characters, after trim |
| `ORDER_NOTES_MAX` | `300` | Characters |
| `ESEWA_PAYMENT_WINDOW_MIN` | `30` | Unpaid eSewa orders auto-cancel after 30 min |
| `PASSWORD_RESET_TTL_MIN` | `30` | Reset token validity |
| `MAX_PRODUCT_IMAGES` | `8` | Per product |
| `MAX_UPLOAD_BYTES` | `5 * 1024 * 1024` | 5 MB per image |
| `ALLOWED_IMAGE_MIME` | `["image/jpeg","image/png","image/webp"]` | |
| `CLOUDINARY_FOLDER` | `"bakery-products"` | Category images go to `bakery-products/categories` |

### 3.1 Canonical enums (exact strings — use verbatim on server and client)

| Enum | Values |
|---|---|
| `Role` | `customer`, `admin` |
| `OrderStatus` | `Pending`, `Confirmed`, `Baking`, `Out for Delivery`, `Ready for Pickup`, `Delivered`, `Cancelled` |
| `PaymentStatus` | `Pending`, `Paid`, `Failed`, `Refund Due`, `Refunded` |
| `PaymentMethod` | `eSewa`, `Khalti`, `COD` (v1.3: `Khalti` added; v1.5: `Stripe` added; eSewa, Khalti and Stripe are the "online" methods) |
| `FulfillmentType` | `delivery`, `pickup` |
| `DietaryTag` | `Eggless`, `Vegan`, `Gluten-Free`, `Sugar-Free` |
| `Allergen` | `Gluten`, `Dairy`, `Eggs`, `Nuts`, `Peanuts`, `Soy`, `Sesame` |
| `CouponType` | `percentage`, `flat` |
| `DeliveryCity` | `Kathmandu`, `Lalitpur`, `Bhaktapur` |
| `ProductSort` | `newest`, `price_asc`, `price_desc`, `top_rated`, `best_selling` |

Categories (seeded, slugs fixed): `Custom Cakes` (`custom-cakes`), `Pastries` (`pastries`), `Artisan Breads` (`artisan-breads`), `Cookies` (`cookies`), `Seasonal Specials` (`seasonal-specials`).

---

## 4. Customer features & user stories

Acceptance criteria (AC) are testable statements. "Server" means the Express API.

### 4.1 Auth & profile

**US-A1 Register.** As a visitor I can create an account with name, email, password (and optional phone).
- AC1: `name` 2–60 chars; `email` valid, stored lowercase, unique; `password` 8–64 chars with ≥1 uppercase, ≥1 lowercase, ≥1 digit; `phone` optional, Nepali mobile `^(\+977)?9[78]\d{8}$`.
- AC2: Any `role` in the body is ignored/stripped; new users are `customer`.
- AC3: On success the JWT is set in the HTTP-only cookie `token` and the user (without password) is returned; a verification email (not a welcome email, v1.4) is sent (failure does not fail the request). See US-A7.
- AC4: Duplicate email → `409 EMAIL_TAKEN`.

**US-A2 Login / logout.** As a user I can log in with email + password and log out.
- AC1: Wrong email or password → `401 INVALID_CREDENTIALS` (same message for both).
- AC2: Logout clears the cookie (`token=; maxAge=0`) and returns 200 even when not logged in.
- AC3: After login the client calls `POST /api/cart/merge` with the guest cart, then clears `localStorage`.

**US-A3 Session.** The SPA calls `GET /api/auth/me` on boot to restore the session; 401 means logged out.

**US-A4 Forgot / reset password.**
- AC1: `POST /forgot-password` always returns 200 with a generic message (no account enumeration).
- AC2: If the account exists, a random 32-byte hex token is emailed as link `${CLIENT_URL}/reset-password/<token>`; only its SHA-256 hash is stored, valid 30 min.
- AC3: `POST /reset-password/:token` with a valid new password updates the password, clears the token fields, sets `passwordChangedAt`, and logs the user in (sets cookie).
- AC4: Invalid or expired token → `400 RESET_TOKEN_INVALID`.
- AC6 (v1.4): a successful reset also sets `isEmailVerified = true`.
- AC5: JWTs issued before `passwordChangedAt` are rejected by `protect` (`401 TOKEN_INVALID`).

**US-A7 Verify email (v1.4).** After signup I receive one email with a link `${CLIENT_URL}/verify-email/<token>` (32 random bytes hex, only the SHA-256 hash stored, valid 24 h, single use).
- AC1: `POST /auth/verify-email/:token` sets `isEmailVerified = true`; it does not log anyone in. Bad, expired or used token → `400 VERIFY_TOKEN_INVALID`.
- AC2: `POST /auth/resend-verification` (logged in) issues a new link and invalidates the old one; already verified → 200 with no email; within 60 s of the previous link → `429 RATE_LIMITED`.
- AC3: Unverified customers can log in and fill a cart, but cannot place an order (`403 EMAIL_NOT_VERIFIED`); checkout shows how to confirm. Orders placed earlier can still be paid or cancelled.

**US-A5 Profile.** I can edit `name` and `phone` (not email, not role). I can change my password by providing `currentPassword` (wrong → `401 INVALID_CREDENTIALS`).

**US-A6 Addresses.** I can add, edit, delete and set a default delivery address (max 5).
- AC1: Fields: `label` (e.g. "Home", ≤ 30), `fullName` (2–60), `phone` (Nepali mobile), `street` (3–120), `area` (2–60, e.g. "Baneshwor"), `city` (DeliveryCity enum), `landmark` (optional ≤ 120), `isDefault`.
- AC2: Exactly one default if ≥ 1 address exists: first address becomes default; setting one default unsets others; deleting the default promotes the oldest remaining.
- AC3: Adding a 6th → `400 ADDRESS_LIMIT`.

### 4.2 Catalog & discovery

**US-C1 Browse & filter.** As a shopper I can list active products with filters combined by AND:
- `category` (one or more slugs, OR within the list), `dietary` (one or more tags — product must have **all** selected tags), `minPrice`/`maxPrice` (NPR, compared to `Product.minPrice` — the cheapest variant), `minRating` (1–5, compared to `ratingAverage`), `search`, `featured`, `seasonal`.
- Sort: `newest` (default, `-createdAt`), `price_asc` (`minPrice`), `price_desc` (`-minPrice`), `top_rated` (`-ratingAverage, -ratingCount`), `best_selling` (`-soldCount`). Tie-breaker `_id` desc.
- Pagination: `page` (default 1), `limit` (default 12, max 48).
- Inactive products and products in inactive categories never appear to customers, and are treated as unavailable in cart, quote, merge, reorder and checkout.

**US-C2 Live search.** The search box debounces 300 ms on the client and calls the list endpoint with `search` (2–50 chars) and `limit=6` for suggestions; Enter navigates to `/shop?search=…`. Server matches case-insensitively on `name` and `tags` using an **escaped** regex (no user regex).

**US-C3 Product detail.** Shows gallery, description, ingredients, allergens, dietary badges, shelf life, variants, option selectors, inscription field (only if `allowsInscription`), lead time badge, stock badge, rating summary and reviews.
- Price shown = selected variant's `price`; changes instantly when a variant pill is selected.
- Lead-time badge: if `leadTimeHours > 0` show `Requires {leadTimeHours}h advance notice`; else `Available same day`.
- Stock badge: `stock === 0` → "Sold out today" (Add to Cart disabled); `1–5` → "Only {n} left today"; otherwise "In stock".
- Option rules: if a product's `flavors` / `sponges` / `frostings` array is non-empty, the customer must choose exactly one value from it; otherwise that option must be absent.
- Inscription: optional; trimmed; 1–60 chars; letters, digits, spaces and basic punctuation `. , ! ? ' & - : ( ) #` and emoji are allowed; `<` and `>` are rejected. Live counter `n/60`.

### 4.3 Cart & wishlist

**US-K1 Guest cart.** Stored in `localStorage` key `bakery_guest_cart` as `{ "version": 1, "items": [GuestCartItem] }` where `GuestCartItem = { productId, variantId, quantity, flavor?, sponge?, frosting?, inscription? }`. Client asks the server for display prices with `POST /api/cart/quote` (public).

**US-K2 Server cart.** Logged-in users' cart is stored in MongoDB (`Cart`, one per user). Every cart response is **re-priced from the DB** (prices are never stored as authoritative in the cart).

**US-K3 Line identity.** Two lines are the *same line* if `productId + variantId + flavor + sponge + frosting + inscription` are all equal (missing ≡ empty string). Adding a same line increments quantity (capped at 20).

**US-K4 Merge on login.** See API contract §Cart merge. Rules: each guest item is validated; invalid items are skipped with a reason and the product name (or `null`); same lines are summed and capped at `min(20, stock)` (reported as `adjusted` with reason `MAX_QUANTITY_EXCEEDED` or `OUT_OF_STOCK`); the coupon is not merged (server cart coupon retained). Client clears `localStorage` after a 200 response.

**US-K5 Quantity & stock check.** Quantity 1–20 per line. At add/update time the server checks that the **total quantity of that product across all lines ≤ product.stock**, else `409 INSUFFICIENT_STOCK`. (The hard, atomic check happens at order placement / payment.)

**US-K6 Coupon.** A logged-in user can apply one coupon to the cart; it is validated on apply and re-validated on every cart read and at checkout. If it becomes invalid, the cart response includes `coupon: null` and `couponError: { code, message }` and the coupon is removed from the cart.

**US-K7 Breakdown.** Cart drawer and page show `subtotal`, `discount`, `tax (13%)`, `deliveryFee` (shown for the chosen fulfilment type; drawer assumes `delivery` and notes "Free delivery over Rs. 2,000"), and `total`.

**US-K8 Wishlist.** Logged-in user can toggle a product (heart icon). Guests clicking the heart are sent to login. Wishlist list returns product cards; inactive products are shown with "Unavailable".

### 4.4 Checkout, payment & orders

**US-O1 Checkout page** (login required; cart must not be empty).
- Fulfilment toggle: `pickup` (bakery address shown, no fee) or `delivery` (choose saved address or add new; city must be in Kathmandu Valley).
- Date picker shows today … today+14. Server endpoint `GET /api/orders/slots` returns, per date, each slot with `available` and `reason` (`LEAD_TIME`, `FULL`, `PAST`), computed from the **current server cart's longest lead time**. Dates with zero available slots are disabled.
- Order notes (optional ≤ 300 chars).
- Payment: `eSewa` or `COD`.
- Place order → `POST /api/orders`. For COD → redirect to `/order-confirmation/:id`. For eSewa → response contains signed form fields; the client auto-submits a hidden form to `VITE_ESEWA_GATEWAY_URL`.

**US-O2 Server validation at placement.** Server re-validates everything: items active, options valid, coupon valid, lead time & slot & capacity, delivery city & minimum order, stock. Prices are recomputed from the DB; client-sent prices are ignored (and not accepted by the schema).

**US-O3 Order confirmation email** (HTML) with order number, items (inscriptions highlighted), fulfilment type, date + slot, address (delivery), price breakdown, payment method & status. Sent at placement for COD, at verified payment for eSewa.

**US-O4 Order tracking.** `/account/orders/:id` shows a step timeline:
- Delivery: `Pending → Confirmed → Baking → Out for Delivery → Delivered`
- Pickup: `Pending → Confirmed → Baking → Ready for Pickup → Delivered` (label the last step "Picked up" in the UI for pickup orders; stored value is still `Delivered`)
- `Cancelled` shows a red terminal state with reason. Timestamps come from `statusHistory`.

**US-O5 Cancel.** Customer may cancel **only while `status === "Pending"`** (`409 ORDER_NOT_CANCELLABLE` otherwise). Reason optional (≤ 200). Effects: see §8 and §10.

**US-O6 Invoice.** `/account/orders/:id/invoice` renders a print-optimized page (bakery name, PAN placeholder, order number, dates, items, breakdown, payment) and calls `window.print()` from a button. No server PDF.

**US-O7 Reorder.** "Order again" calls `POST /api/orders/:id/reorder` which adds every still-valid line (current price, same options & inscription) to the server cart and returns the cart plus a `skipped` list (inactive / variant removed / out of stock). Client then opens the cart drawer.

**US-O8 Pay again.** For an eSewa order with `paymentStatus` `Pending` or `Failed` and `status === "Pending"` that has not expired, the order page shows "Pay with eSewa" which calls `POST /api/payments/esewa/initiate` and auto-submits the form.

### 4.5 Reviews

**US-R1** A customer may review a product only if they have at least one order with `status === "Delivered"` containing that product ("verified buyer"); else `403 REVIEW_NOT_ELIGIBLE`.
**US-R2** One review per user per product (`409 REVIEW_EXISTS`); editable and deletable by its author.
**US-R3** Rating integer 1–5, `title` optional ≤ 80, `comment` 10–1000 chars. Reviews are published immediately (`isHidden: false`); admin can hide or delete.
**US-R4** `Product.ratingAverage` (rounded to 1 decimal) and `ratingCount` are recomputed from **visible** reviews after every create/update/delete/hide/unhide.

---

## 5. Admin features & user stories

All admin endpoints use `protect, authorize('admin')`. Admin UI is under `/admin/*` guarded by `AdminRoute`.

**US-D1 Dashboard** (`GET /api/admin/stats?range=7d|30d`):
- KPI `totalRevenue` = Σ `pricing.total` of orders with `paymentStatus === "Paid"` (all-time) and `rangeRevenue` for the range.
- `totalOrders` = count of all orders except those auto-cancelled for non-payment (`cancelReason === "Payment not completed"`); `rangeOrders` likewise in range.
- `averageOrderValue` = `totalRevenue / paidOrderCount` rounded to integer (0 if none).
- `lowStockCount` = active products with `stock <= 5`.
- `revenueSeries`: one point per Kathmandu calendar day in the range (zero-filled), `{ date: "YYYY-MM-DD", revenue, orders }`, revenue by `paidAt` day.
- `statusBreakdown`: count per OrderStatus (all 7 keys present, zero allowed).
- `topProducts`: top 5 by `soldCount` (name, slug, image, soldCount, revenue estimate not required).
- `lowStock`: up to 10 active products with `stock <= 5`, ascending stock.
- `recentOrders`: latest 8 orders (summary).

**US-D2 Products.** Admin can list all products (incl. inactive) with search, category filter, `lowStock=true` filter, pagination; create/edit products (JSON); upload 1–8 images (multipart, field `images`); delete a single image (Cloudinary asset destroyed); reorder images / set primary (first image is primary); toggle `isActive` / `isFeatured` / `isSeasonal`; set daily `stock` (absolute value, 0–9999); delete product (all Cloudinary assets destroyed, reviews deleted, removed from wishlists; past orders keep their snapshots).
- Variant builder: 1–6 variants `{ label, weightGrams?, price }`; labels unique within product (case-insensitive). Typical labels `500g`, `1kg`, `2kg`, `Single`, `Box of 6`.
- Dietary tag builder: checkbox list of the DietaryTag enum.
- Option lists: `flavors`, `sponges`, `frostings` — each 0–10 strings, 1–40 chars, unique.

**US-D3 Orders.** List with filters `status`, `paymentMethod`, `paymentStatus`, `fulfillmentType`, `dateFrom`/`dateTo` (on `scheduledDate`, or `createdAt` with `dateField=createdAt`), `hasInscription=true`, `search` (order number or customer email). Status tabs show counts. Order rows with inscriptions show a prominent badge and the inscription text.
- Update status following §9 transitions; each change appends `statusHistory` and sends the Status Update email.
- Mark COD paid (only `paymentMethod === "COD"`, not `Cancelled`, `isPaid === false`).
- Mark refunded (only `paymentStatus === "Refund Due"`) → `Refunded`.

**US-D4 Categories.** CRUD (name unique, slug auto from name, description, image, `isActive`, `sortOrder`). Delete blocked if any product references it → `409 CATEGORY_HAS_PRODUCTS` with count (v1.2, §17.6).

**US-D5 Coupons.** Create, edit, activate/deactivate, delete (only if `usedCount === 0`, else `409 COUPON_IN_USE` — deactivate instead). Fields per §12.6.

**US-D6 Customers.** List customers (role `customer`) with `orderCount` (excluding non-payment auto-cancels), `totalSpent` (Σ total of `Paid` orders), `lastOrderAt`; search by name/email; sort by `createdAt`, `totalSpent`, `orderCount`.

**US-D7 Reviews.** List all reviews (filter by product, rating, `isHidden`); hide/unhide; delete.

---

## 6. Pricing rules

All money values are **integers in NPR** (whole rupees). Product variant prices are integers. Rounding uses `Math.round` (half away from zero for positives) and is applied **once per derived amount** in this exact order:

```
lineTotal_i   = variant.price_i × quantity_i                      (integer, exact)
subtotal      = Σ lineTotal_i
discount      = couponDiscount(subtotal)                          (integer, 0 ≤ discount ≤ subtotal)
taxableAmount = subtotal − discount
tax           = Math.round(taxableAmount × TAX_RATE)              (TAX_RATE = 0.13)
deliveryFee   = fulfillmentType === "delivery"
                  ? (taxableAmount >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE)
                  : 0                                              (150 / free ≥ 2000)
total         = taxableAmount + tax + deliveryFee
```

Coupon discount:
- `percentage`: `Math.round(subtotal × value / 100)`, then capped at `maxDiscount` if set.
- `flat`: `Math.min(value, subtotal)`.
- Coupon is only applicable if `subtotal >= minOrderValue` (comparison on **subtotal before discount**).

Delivery minimum: if `fulfillmentType === "delivery"` and `taxableAmount < 500` → `400 MIN_ORDER_NOT_MET`.

**Worked example** (used throughout the API contract):
- Cart: 1 × "Belgian Chocolate Truffle Cake" 1kg @ Rs. 1,500 + 2 × "Butter Croissant" Single @ Rs. 150 → subtotal **1,800**
- Coupon `WELCOME10` (10%) → discount **180**
- taxableAmount **1,620** → tax `round(210.6)` = **211**
- Delivery, 1,620 < 2,000 → deliveryFee **150**
- total = 1,620 + 211 + 150 = **1,981**

Mapping to eSewa fields: `amount = taxableAmount (1620)`, `tax_amount = tax (211)`, `product_service_charge = 0`, `product_delivery_charge = deliveryFee (150)`, `total_amount = total (1981)`. Invariant: `amount + tax_amount + product_service_charge + product_delivery_charge === total_amount`.

A single pure function `computePricing({ lines, coupon, fulfillmentType })` in `server/src/services/pricing.service.js` must implement this and be used by cart reads, cart quote, order creation and tests.

---

## 7. Fulfilment rules

### 7.1 Lead time
- Each product has `leadTimeHours` (integer 0–168). Defaults: breads/pastries/cookies `0`, standard cakes `24`, Custom Cakes `48`.
- **Cart lead time** `L = max(MIN_PREP_HOURS (2), max(leadTimeHours of all cart products))`.
- A slot is **selectable** iff `slotStart (Kathmandu local datetime of scheduledDate + slot start time) >= now + L hours`.
- Example: now = 2026-12-16 15:30 NPT, cart has a 24h cake → earliest slot start ≥ 2026-12-17 15:30 → first selectable delivery slot is `2026-12-17 16:00-18:00`.

### 7.2 Date window
- `scheduledDate` is a string `YYYY-MM-DD` in Kathmandu local date.
- Allowed range: `todayNPT ≤ scheduledDate ≤ todayNPT + 14 days`. The bakery is open every day (no closed days in MVP).

### 7.3 Time slots
- `delivery` slots: `10:00-12:00`, `12:00-14:00`, `14:00-16:00`, `16:00-18:00`, `18:00-20:00`.
- `pickup` slots: `08:00-10:00`, `10:00-12:00`, `12:00-14:00`, `14:00-16:00`, `16:00-18:00`, `18:00-20:00`.
- `timeSlot` must be one of the list for the chosen fulfilment type → else `400 VALIDATION_ERROR`.
- Capacity: count of orders with same `scheduledDate`, `timeSlot`, `fulfillmentType` and `status !== "Cancelled"` must be `< 10`, else `409 SLOT_UNAVAILABLE`. (Count-then-insert race is accepted for MVP; a slight overbook is tolerable.)
- Slot reasons returned by the slots endpoint: `PAST` (slot start ≤ now), `LEAD_TIME` (start < now + L), `FULL` (capacity reached). Priority: PAST > LEAD_TIME > FULL.
- Violations at placement: lead time → `400 LEAD_TIME_VIOLATION`; date out of window → `400 DATE_OUT_OF_RANGE`.

### 7.4 Delivery zone
- Delivery address `city` must be in `DeliveryCity`. Address is **snapshotted** onto the order (later edits to saved addresses don't affect orders).
- Pickup location (display constant): "Artisan Bakery, Jhamsikhel Road, Lalitpur" — client constant.

---

## 8. Inventory & stock-decrement rules

- **Stock is product-level**: `Product.stock` = units available today (any variant consumes 1 unit per quantity). Admin sets it daily (absolute value). No automatic nightly reset in MVP.
- `soldCount` increments by quantity whenever stock is decremented, and decrements on restock.

| Event | COD | eSewa |
|---|---|---|
| Add/update cart | Soft check (sum qty ≤ stock) | Same |
| Place order | **Atomic decrement now.** If any item fails, roll back already-decremented items and return `409 INSUFFICIENT_STOCK` (no order created). | **Availability check only** (stock ≥ qty for each product), no decrement. Fails → `409 INSUFFICIENT_STOCK`. |
| Payment verified | n/a | **Atomic decrement now** (exactly once, by the request that flips `isPaid` false→true). If decrement fails for any item → roll back that order's partial decrements, keep order paid, set `stockShortfall: true`, append `statusHistory` note "Stock shortfall at payment — contact customer", admin resolves manually (cancel → `Refund Due`, or bake extra). |
| Customer/admin cancel | If `stockDecremented`, restock (`$inc stock +qty, soldCount −qty`) | Same (only if `stockDecremented`) |
| Auto-expire unpaid eSewa | n/a | No stock to restore (never decremented) |

Atomic decrement pattern (no transactions — standalone MongoDB):
```js
Product.findOneAndUpdate(
  { _id: productId, isActive: true, stock: { $gte: qty } },
  { $inc: { stock: -qty, soldCount: qty } },
  { new: true }
)
```
Aggregate quantities per product first (two lines of the same product = one decrement of the summed qty). On failure, compensate with `$inc: { stock: +qty, soldCount: -qty }` for products already decremented in this operation. Set `order.stockDecremented = true` only after all succeed.

Coupon usage (`Coupon.usedCount`) follows the same timing as stock: COD at placement, eSewa at verified payment, via
`Coupon.findOneAndUpdate({ _id, $or: [{ maxUses: null }, { $expr: { $lt: ["$usedCount", "$maxUses"] } }] }, { $inc: { usedCount: 1 } })`.
At COD placement a failed increment → `400 COUPON_USAGE_LIMIT` (roll back stock). At eSewa verification a failed increment is ignored (customer already paid the discounted price; honour it). On cancellation of an order with `couponCounted: true`, decrement `usedCount` (not below 0).

### 8.1 Unpaid eSewa orders
- Created with `paymentStatus: "Pending"`, `status: "Pending"`, `expiresAt = createdAt + 30 min`.
- The cart is **cleared on order creation** for both payment methods (the order now holds the items; the customer can "Pay with eSewa" again from the order page or use Reorder).
- A failure callback (`POST /api/payments/esewa/failure`, owner only) sets `paymentStatus: "Failed"` but leaves the order `Pending` and payable until `expiresAt`.
- Each initiate generates a **new** `transaction_uuid` (eSewa rejects reused UUIDs); previous UUIDs are kept in `esewa.attempts`.
- Expiry job: `expireStaleEsewaOrders()` in `services/order.service.js` cancels orders where `paymentMethod === "eSewa"`, `isPaid === false`, `status === "Pending"`, `expiresAt < now` → `status: "Cancelled"`, `paymentStatus: "Failed"`, `cancelReason: "Payment not completed"`, history entry by `system`. It runs every 5 minutes via `setInterval` started in `server.js` only (never in `app.js`, so tests are unaffected) and is exported for tests. No email is sent for auto-expiry.
- Late payment: if verification finds `COMPLETE` for an order already auto-cancelled, set `isPaid: true`, `paidAt`, `paymentStatus: "Refund Due"`, keep `Cancelled`, do not decrement stock, respond `409 ORDER_EXPIRED` (message: "Payment received after the order expired. A refund will be processed.").

---

## 9. Order state machine

```
                 ┌──────────────► Cancelled ◄──────────────┐
                 │ (customer: only from Pending;           │
                 │  admin: from Pending/Confirmed/Baking)  │
Pending ──► Confirmed ──► Baking ──┬──► Out for Delivery ──► Delivered   (delivery)
                                   └──► Ready for Pickup ──► Delivered   (pickup)
```

Allowed transitions (admin `PATCH /api/admin/orders/:id/status`):

| From | To (allowed) | Conditions |
|---|---|---|
| `Pending` | `Confirmed`, `Cancelled` | eSewa orders can be `Confirmed` only when `isPaid === true` (`409 PAYMENT_REQUIRED`) |
| `Confirmed` | `Baking`, `Cancelled` | |
| `Baking` | `Out for Delivery` (delivery only), `Ready for Pickup` (pickup only), `Cancelled` | Wrong branch → `409 INVALID_STATUS_TRANSITION` |
| `Out for Delivery` | `Delivered` | |
| `Ready for Pickup` | `Delivered` | |
| `Delivered` | — (terminal) | |
| `Cancelled` | — (terminal) | |

Any other transition → `409 INVALID_STATUS_TRANSITION`. Same-status → `409 INVALID_STATUS_TRANSITION`.

On every status change: push `{ status, at: now, by: <userId|null>, byRole: "admin"|"customer"|"system", note }` to `statusHistory`; set `deliveredAt` when `Delivered`, `cancelledAt` + `cancelReason` when `Cancelled`; send Status Update email (not for system auto-expiry).

Cancellation side effects (customer or admin): restock if `stockDecremented`; release coupon usage if `couponCounted`; if `isPaid` and `paymentStatus === "Paid"` → `paymentStatus: "Refund Due"`.

---

## 10. Payment state machine

```
COD:    Pending ──(admin mark-paid)──► Paid ──(cancel)──► Refund Due ──(admin mark-refunded)──► Refunded
eSewa:  Pending ──(verify COMPLETE)──► Paid ──(cancel)──► Refund Due ──(admin)──► Refunded
           │  ▲
           ▼  │ (re-initiate)
         Failed ──(auto-expire)──► Failed (order Cancelled)
Khalti: Pending ──(lookup Completed + amount match)──► Paid ──(cancel)──► Refund Due ──(admin)──► Refunded
Stripe (v1.5): same, verified by retrieving the Checkout Session (complete + paid + amount match)
           │  ▲   (lookup Pending/Initiated → stays Pending, "still processing")
           ▼  │ (re-initiate: new pidx)
         Failed (lookup User canceled / Expired) ──(auto-expire)──► Failed (order Cancelled)
Online → COD: Pending|Failed ──(switch-to-cod, §17.7/§18)──► COD Pending
```

- `isPaid` (Boolean) mirrors "money has been received" (`true` for `Paid`, `Refund Due`, `Refunded`).
- eSewa paid order is trusted only after: (1) HMAC-SHA256 response signature verification over `signed_field_names`, (2) `product_code` & `transaction_uuid` match, (3) amount match, (4) server-side status check returns `COMPLETE`. Marking paid is idempotent via a conditional update on `isPaid: false`.
- Full eSewa flow, field list and examples: `API_CONTRACT.md` §12.
- Khalti paid order is trusted only after a **server-side lookup** (`POST /epayment/lookup/` with our secret key) returns `status: "Completed"` **and** `total_amount === order.pricing.total × 100` (paisa). Return-URL query parameters are never trusted. Same idempotent `isPaid: false → true` claim. Full flow: SPEC §18, `API_CONTRACT.md` §12A.

---

## 11. Email notifications (Nodemailer → Mailtrap in dev)

All templates: responsive HTML (single-column, inline CSS, max-width 600 px, brand colours terracotta `#C85A32` and ink `#1F1916`), plain-text alternative, `from = MAIL_FROM`. **Email failures are logged and never fail the request** (fire-and-forget with `.catch`).

| Trigger | Template | Recipient | Key content |
|---|---|---|---|
| Register | `emailVerification` (v1.4) | user | Welcome, "confirm your email" link `${CLIENT_URL}/verify-email/<token>`, expires in 24 hours. Replaces the `welcome` email, whose template is kept but unused |
| Resend verification | `emailVerification` | user | Same, new token |
| Forgot password | `passwordReset` | user | Reset link `${CLIENT_URL}/reset-password/<token>`, "expires in 30 minutes" |
| COD order placed / eSewa, Khalti or Stripe payment verified / switched to COD | `orderConfirmation` | customer | Order number, items with variant/options, **inscription highlighted** per line, fulfilment type, date + slot, address or pickup location, breakdown (subtotal, discount + code, VAT 13%, delivery, total), payment method & status, link to `/account/orders/:id` |
| Status change (admin or customer cancel) | `orderStatusUpdate` | customer | New status, note, timeline snapshot, link to order |
| Admin mark COD paid / refunded | `orderStatusUpdate` (payment variant) | customer | "Payment received" / "Refund processed" |

**v1.4:** the two order templates (`orderConfirmation`, `orderStatusUpdate`) are sent only when `ORDER_EMAILS_ENABLED` is true (§19). Auth emails (verification, password reset) are always sent.

---

## 12. Mongoose schemas

Conventions for all models: `timestamps: true`; `toJSON: { virtuals: true, versionKey: false, transform }` removing `__v`; ids exposed as `_id` (string in JSON). Strings are `trim: true` unless stated. Validation messages are human-readable.

### 12.1 User

```js
const addressSchema = new Schema({
  label:     { type: String, trim: true, maxlength: 30, default: 'Home' },
  fullName:  { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
  phone:     { type: String, required: true, trim: true, match: /^(\+977)?9[78]\d{8}$/ },
  street:    { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
  area:      { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
  city:      { type: String, required: true, enum: ['Kathmandu', 'Lalitpur', 'Bhaktapur'] },
  landmark:  { type: String, trim: true, maxlength: 120, default: '' },
  isDefault: { type: Boolean, default: false },
}, { _id: true, timestamps: true });

const userSchema = new Schema({
  name:      { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
  email:     { type: String, required: true, unique: true, lowercase: true, trim: true,
               match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ , maxlength: 254 },
  password:  { type: String, required: true, minlength: 8, select: false },
  role:      { type: String, enum: ['customer', 'admin'], default: 'customer' },
  phone:     { type: String, trim: true, match: /^(\+977)?9[78]\d{8}$/, default: undefined },
  addresses: { type: [addressSchema], validate: [a => a.length <= 5, 'Maximum 5 addresses'] },
  wishlist:  [{ type: Schema.Types.ObjectId, ref: 'Product' }],
  passwordChangedAt:    { type: Date, select: false },
  passwordResetToken:   { type: String, select: false },   // sha256 hex of raw token
  passwordResetExpires: { type: Date, select: false },
  isEmailVerified:      { type: Boolean, default: false },           // v1.4
  emailVerifyToken:     { type: String, select: false },             // sha256 hex of raw token (v1.4)
  emailVerifyExpires:   { type: Date, select: false },               // 24 h (v1.4)
}, { timestamps: true });
```
- Indexes: `{ email: 1 }` unique; `{ role: 1, createdAt: -1 }`; `{ passwordResetToken: 1 }` sparse; `{ emailVerifyToken: 1 }` sparse (v1.4).
- Hooks: `pre('save')` — if `password` modified: `bcrypt.hash(password, 10)`; if modified and not new, set `passwordChangedAt = Date.now() - 1000`.
- Methods: `comparePassword(candidate)`, `createPasswordResetToken()` (returns raw token, sets hash + expiry 30 min), `createEmailVerifyToken()` (same pattern, expiry 24 h; v1.4), `changedPasswordAfter(jwtIatSeconds)`.
- `toJSON` must remove `password`, `passwordResetToken`, `passwordResetExpires`, `passwordChangedAt`, `emailVerifyToken`, `emailVerifyExpires` (v1.4); `isEmailVerified` stays and is never settable through register or `PATCH /auth/me`.
- Wishlist: unique entries enforced with `$addToSet`; max 100.

### 12.2 Category

```js
const categorySchema = new Schema({
  name:        { type: String, required: true, unique: true, trim: true, minlength: 2, maxlength: 50 },
  slug:        { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  description: { type: String, trim: true, maxlength: 300, default: '' },
  image:       { url: { type: String, default: '' }, publicId: { type: String, default: '' } },
  isActive:    { type: Boolean, default: true },
  sortOrder:   { type: Number, default: 0, min: 0, max: 999 },
}, { timestamps: true });
```
- Indexes: `{ slug: 1 }` unique, `{ name: 1 }` unique, `{ isActive: 1, sortOrder: 1 }`.
- Hook: `pre('validate')` — if `name` modified, `slug = slugify(name)`.
- Virtual (optional, populate-count): `productCount` computed in the controller via aggregation (not stored).

### 12.3 Product

```js
const imageSchema = new Schema({
  url:      { type: String, required: true },          // Cloudinary secure_url (or seed Unsplash URL)
  publicId: { type: String, default: '' },             // '' for seed images not hosted on Cloudinary
  alt:      { type: String, trim: true, maxlength: 120, default: '' },
}, { _id: true });

const variantSchema = new Schema({
  label:       { type: String, required: true, trim: true, minlength: 1, maxlength: 30 }, // "500g", "1kg", "Box of 6"
  weightGrams: { type: Number, min: 1, max: 10000 },
  price:       { type: Number, required: true, min: 1, max: 100000,
                 validate: { validator: Number.isInteger, message: 'Price must be a whole number of rupees' } },
}, { _id: true });

const productSchema = new Schema({
  name:        { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  slug:        { type: String, required: true, unique: true, lowercase: true },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
  category:    { type: Schema.Types.ObjectId, ref: 'Category', required: true },
  images:      { type: [imageSchema], validate: [a => a.length <= 8, 'Maximum 8 images'] },
  variants:    { type: [variantSchema], validate: [a => a.length >= 1 && a.length <= 6, '1–6 variants required'] },
  flavors:     { type: [String], default: [] },        // each 1–40 chars, unique, max 10
  sponges:     { type: [String], default: [] },
  frostings:   { type: [String], default: [] },
  allowsInscription: { type: Boolean, default: false },
  dietaryTags: [{ type: String, enum: ['Eggless', 'Vegan', 'Gluten-Free', 'Sugar-Free'] }],
  allergens:   [{ type: String, enum: ['Gluten', 'Dairy', 'Eggs', 'Nuts', 'Peanuts', 'Soy', 'Sesame'] }],
  ingredients: { type: [String], default: [] },        // each ≤ 60 chars, max 30
  tags:        { type: [String], default: [] },        // lowercase search keywords, max 15
  shelfLifeDays: { type: Number, min: 0, max: 60, default: 2 },
  leadTimeHours: { type: Number, min: 0, max: 168, default: 0, validate: Number.isInteger },
  stock:       { type: Number, min: 0, max: 9999, default: 0, validate: Number.isInteger },
  soldCount:   { type: Number, min: 0, default: 0 },
  minPrice:    { type: Number, min: 0, default: 0 },   // denormalized = min(variants.price)
  ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
  ratingCount: { type: Number, min: 0, default: 0 },
  isActive:    { type: Boolean, default: true },
  isFeatured:  { type: Boolean, default: false },
  isSeasonal:  { type: Boolean, default: false },
}, { timestamps: true });
```
- Indexes: `{ slug: 1 }` unique; `{ isActive: 1, category: 1, createdAt: -1 }`; `{ isActive: 1, minPrice: 1 }`; `{ isActive: 1, ratingAverage: -1 }`; `{ isActive: 1, soldCount: -1 }`; `{ isActive: 1, isFeatured: 1 }`; `{ dietaryTags: 1 }`; `{ stock: 1 }`; text-free (search uses escaped regex on `name` and `tags`; catalog is small).
- Hooks: `pre('validate')` — `slug = slugify(name)` when name changes, append `-2`, `-3`… on collision (handled in service); `minPrice = Math.min(...variants.map(v => v.price))`; dedupe and trim option arrays; lowercase tags; variant labels unique case-insensitive (validation error otherwise).
- Virtuals: `primaryImage` → `images[0]?.url ?? null`; `isLowStock` → `stock <= 5`; `inStock` → `stock > 0`; `leadTimeLabel` → `leadTimeHours > 0 ? \`Requires ${leadTimeHours}h advance notice\` : 'Available same day'`.
- Post `findOneAndDelete` handled in service (not hook): destroy Cloudinary assets with non-empty `publicId`, delete reviews, `$pull` from all wishlists.

### 12.4 Cart

```js
const cartItemSchema = new Schema({
  product:     { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  variantId:   { type: Schema.Types.ObjectId, required: true },     // Product.variants._id
  quantity:    { type: Number, required: true, min: 1, max: 20, validate: Number.isInteger },
  flavor:      { type: String, trim: true, maxlength: 40, default: '' },
  sponge:      { type: String, trim: true, maxlength: 40, default: '' },
  frosting:    { type: String, trim: true, maxlength: 40, default: '' },
  inscription: { type: String, trim: true, maxlength: 60, default: '' },
}, { _id: true, timestamps: true });

const cartSchema = new Schema({
  user:       { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items:      { type: [cartItemSchema], validate: [a => a.length <= 30, 'Maximum 30 cart lines'] },
  couponCode: { type: String, uppercase: true, trim: true, default: null },
}, { timestamps: true });
```
- Index: `{ user: 1 }` unique.
- Prices are **not** stored. Every read populates products and builds the priced cart (see API contract `PricedCart`). Lines whose product is deleted/inactive or whose variant no longer exists are removed on read and reported in `removedItems`.

### 12.5 Order

```js
const orderItemSchema = new Schema({
  product:      { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  name:         { type: String, required: true },
  slug:         { type: String, required: true },
  image:        { type: String, default: '' },
  variantId:    { type: Schema.Types.ObjectId, required: true },
  variantLabel: { type: String, required: true },
  flavor:       { type: String, default: '' },
  sponge:       { type: String, default: '' },
  frosting:     { type: String, default: '' },
  inscription:  { type: String, default: '' },
  unitPrice:    { type: Number, required: true, min: 0 },
  quantity:     { type: Number, required: true, min: 1, max: 20 },
  lineTotal:    { type: Number, required: true, min: 0 },
  leadTimeHours:{ type: Number, default: 0 },
}, { _id: true });

const statusHistorySchema = new Schema({
  status: { type: String, enum: ORDER_STATUSES, required: true },
  at:     { type: Date, default: Date.now },
  by:     { type: Schema.Types.ObjectId, ref: 'User', default: null },
  byRole: { type: String, enum: ['customer', 'admin', 'system'], required: true },
  note:   { type: String, maxlength: 300, default: '' },
}, { _id: false });

const orderSchema = new Schema({
  orderNumber: { type: String, required: true, unique: true },   // "BK-261216-7QK2M"
  user:        { type: Schema.Types.ObjectId, ref: 'User', required: true },
  customer:    { name: String, email: String, phone: String },  // snapshot at placement
  items:       { type: [orderItemSchema], validate: [a => a.length >= 1, 'Order needs at least one item'] },
  hasInscription: { type: Boolean, default: false },              // pre-validate: items.some(i => i.inscription)

  fulfillment: {
    type:          { type: String, enum: ['delivery', 'pickup'], required: true },
    scheduledDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },  // Kathmandu local date
    timeSlot:      { type: String, required: true },                                 // "14:00-16:00"
    address: {                                                                       // required iff delivery
      label: String, fullName: String, phone: String, street: String,
      area: String, city: { type: String, enum: ['Kathmandu', 'Lalitpur', 'Bhaktapur'] }, landmark: String,
    },
  },

  pricing: {
    subtotal:    { type: Number, required: true, min: 0 },
    couponCode:  { type: String, default: null },
    discount:    { type: Number, default: 0, min: 0 },
    taxableAmount: { type: Number, required: true, min: 0 },  // = subtotal − discount
    taxRate:     { type: Number, default: 0.13 },
    tax:         { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, required: true, min: 0 },
    total:       { type: Number, required: true, min: 0 },
  },
  coupon:        { type: Schema.Types.ObjectId, ref: 'Coupon', default: null },
  couponCounted: { type: Boolean, default: false },

  paymentMethod: { type: String, enum: ['eSewa', 'Khalti', 'COD'], required: true },
  paymentStatus: { type: String, enum: ['Pending', 'Paid', 'Failed', 'Refund Due', 'Refunded'], default: 'Pending' },
  isPaid:        { type: Boolean, default: false },
  paidAt:        { type: Date, default: null },
  refundedAt:    { type: Date, default: null },
  esewa: {
    transactionUuid: { type: String, default: null },   // latest attempt
    attempts:        [{ transactionUuid: String, createdAt: { type: Date, default: Date.now } }],
    transactionCode: { type: String, default: null },   // from success payload
    refId:           { type: String, default: null },   // from status check
    verifiedAt:      { type: Date, default: null },
  },
  khalti: {                                           // v1.3, Khalti orders only
    pidx:          { type: String, default: null },   // current attempt
    paymentUrl:    { type: String, default: null },   // current attempt's https://test-pay.khalti.com/?pidx=…
    expiresAt:     { type: Date, default: null },     // Khalti's expires_at for the current pidx
    attempt:       { type: Number, default: 0 },      // number of initiate attempts so far
    attempts:      [{ pidx: String, purchaseOrderId: String, createdAt: { type: Date, default: Date.now } }],
    transactionId: { type: String, default: null },   // from lookup
    lookupStatus:  { type: String, default: null },   // last lookup status, verbatim
    mobile:        { type: String, default: null },   // payer's Khalti ID, from callback/lookup (masked in customer views)
  },
  expiresAt:     { type: Date, default: null },          // unpaid online orders (eSewa or Khalti) only

  status:        { type: String, enum: ORDER_STATUSES, default: 'Pending' },
  statusHistory: [statusHistorySchema],
  notes:         { type: String, trim: true, maxlength: 300, default: '' },
  stockDecremented: { type: Boolean, default: false },
  stockShortfall:   { type: Boolean, default: false },
  deliveredAt:   { type: Date, default: null },
  cancelledAt:   { type: Date, default: null },
  cancelReason:  { type: String, maxlength: 200, default: '' },
}, { timestamps: true });
```
`ORDER_STATUSES = ['Pending','Confirmed','Baking','Out for Delivery','Ready for Pickup','Delivered','Cancelled']`.

- Indexes: `{ orderNumber: 1 }` unique; `{ user: 1, createdAt: -1 }`; `{ status: 1, createdAt: -1 }`; `{ 'khalti.pidx': 1 }` unique with `partialFilterExpression: { 'khalti.pidx': { $type: 'string' } }` (v1.3); `{ 'khalti.attempts.pidx': 1 }` (v1.3); `{ 'esewa.transactionUuid': 1 }` unique with `partialFilterExpression: { 'esewa.transactionUuid': { $type: 'string' } }` (not sparse — COD orders store `null`, which a sparse index would still index); `{ 'esewa.attempts.transactionUuid': 1 }`; `{ 'fulfillment.scheduledDate': 1, 'fulfillment.timeSlot': 1, 'fulfillment.type': 1, status: 1 }` (slot capacity); `{ paymentStatus: 1, paidAt: -1 }` (revenue); `{ paymentMethod: 1, isPaid: 1, status: 1, expiresAt: 1 }` (expiry job); `{ hasInscription: 1, 'fulfillment.scheduledDate': 1 }`.
- Hooks: `pre('validate')` — `hasInscription`; require `fulfillment.address.city` when `type === 'delivery'`; assert `pricing.total === subtotal − discount + tax + deliveryFee`.
- Order number: `BK-${YYMMDD (Kathmandu date)}-${5 random chars from [A-HJ-NP-Z2-9]}`; retry on duplicate key (max 5).
- `transaction_uuid`: `${orderNumber}-${attemptIndex}` (e.g. `BK-261216-7QK2M-1`, `-2`…) — only alphanumerics and hyphens, as eSewa requires.

### 12.6 Coupon

```js
const couponSchema = new Schema({
  code:          { type: String, required: true, unique: true, uppercase: true, trim: true,
                   match: /^[A-Z0-9]{3,20}$/ },
  description:   { type: String, trim: true, maxlength: 140, default: '' },
  type:          { type: String, enum: ['percentage', 'flat'], required: true },
  value:         { type: Number, required: true, min: 1, validate: Number.isInteger },
                 // percentage: 1–90 (validated in pre-validate); flat: 1–100000 NPR
  maxDiscount:   { type: Number, min: 1, default: null },   // percentage only, NPR cap
  minOrderValue: { type: Number, min: 0, default: 0 },      // NPR, compared to subtotal
  expiresAt:     { type: Date, required: true },            // coupon valid while now < expiresAt
  startsAt:      { type: Date, default: Date.now },
  maxUses:       { type: Number, min: 1, default: null },   // null = unlimited
  usedCount:     { type: Number, min: 0, default: 0 },
  isActive:      { type: Boolean, default: true },
}, { timestamps: true });
```
- Indexes: `{ code: 1 }` unique; `{ isActive: 1, expiresAt: 1 }`.
- Virtual `isExpired` → `expiresAt <= now`; `isExhausted` → `maxUses !== null && usedCount >= maxUses`.
- Validation order (first failure wins): not found → `COUPON_NOT_FOUND`; `!isActive` → `COUPON_INACTIVE`; `now < startsAt` → `COUPON_NOT_STARTED`; expired → `COUPON_EXPIRED`; exhausted → `COUPON_USAGE_LIMIT`; `subtotal < minOrderValue` → `COUPON_MIN_ORDER` (message includes the required amount, e.g. "Add Rs. 300 more to use SWEET200"). All with HTTP 400.
- One coupon per order; no per-user limit in MVP.

### 12.7 Review

```js
const reviewSchema = new Schema({
  product:  { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  user:     { type: Schema.Types.ObjectId, ref: 'User', required: true },
  order:    { type: Schema.Types.ObjectId, ref: 'Order', required: true },  // the Delivered order proving purchase
  rating:   { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  title:    { type: String, trim: true, maxlength: 80, default: '' },
  comment:  { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
  isVerifiedPurchase: { type: Boolean, default: true },
  isHidden: { type: Boolean, default: false },
}, { timestamps: true });
```
- Indexes: `{ product: 1, user: 1 }` unique; `{ product: 1, isHidden: 1, createdAt: -1 }`; `{ isHidden: 1, createdAt: -1 }`.
- Static `recalcProductRating(productId)`: aggregate visible reviews → `ratingAverage = Math.round(avg * 10) / 10`, `ratingCount`; called after save, update, delete, hide/unhide.

---

## 13. Non-functional & security requirements

1. **Auth cookie:** name `token`; `httpOnly: true`; `sameSite: 'strict'` + `secure: false` in development/test; `sameSite: 'none'` + `secure: true` in production; `maxAge` = 7 days (matches `JWT_EXPIRE=7d`); `path: '/'`. JWT payload `{ id }` only. The token is never in a JSON body.
2. **Passwords:** bcryptjs, salt rounds 10, `select: false`.
3. **RBAC:** `protect` loads the user from DB on every request (role from DB). `authorize('admin')` on all admin routes. A customer hitting any `/api/admin/*` → 403; anonymous → 401.
4. **Validation:** zod schemas per route for `body`, `params`, `query`; `.strict()` is NOT used — unknown keys are **stripped** (zod default `.strip()`); validated values are placed on `req.body` (replace), `req.params`-derived values on `req.validatedParams`, and query on `req.validatedQuery` (Express 5: never mutate `req.query`). ObjectId params validated with `/^[a-f\d]{24}$/i`.
5. **NoSQL injection:** custom middleware strips keys beginning with `$` or containing `.` from `req.body` and `req.params` (recursively). Query is sanitized into `req.validatedQuery` by zod.
6. **Rate limits:** global `/api` 300 req / 15 min / IP; auth limiter (login, register, forgot-password, reset-password) 10 req / 15 min / IP. Limiters are built by a factory `createRateLimiter({ windowMs, max })` and are **skipped when `NODE_ENV === 'test'` unless `RATE_LIMIT_IN_TEST === 'true'`** so tests can opt in.
7. **Hardening:** `helmet()`, CORS origin `CLIENT_URL` with `credentials: true`, JSON body limit `100kb` (larger → `413 PAYLOAD_TOO_LARGE`), optional `TRUST_PROXY` env passed to `app.set('trust proxy', …)` when set, `cookie-parser`, centralized error handler (stack only when `NODE_ENV !== 'production'`), 404 handler returning the error envelope.
8. **Payments:** server recomputes totals; eSewa trust rules §10; idempotent `isPaid` flip.
9. **Uploads:** admin only, multer memory storage, ≤ 5 MB each, max 8 files per request, MIME in allowed list (check `mimetype` and file extension) → else `415 UNSUPPORTED_FILE_TYPE` / `413 FILE_TOO_LARGE`. If the DB write after upload fails, destroy the just-uploaded Cloudinary assets.
10. **Performance:** list endpoints use `.lean()` and projections; product list ≤ 300 ms on seed data locally.
11. **Accessibility:** WCAG AA contrast, keyboard-navigable drawers/modals (focus trap, Esc to close), labelled form controls, `alt` on images.
12. **Responsiveness:** mobile-first; filter sidebar becomes a drawer below `lg` (1024 px); admin sidebar collapsible.
13. **Logging:** no secrets or full eSewa signatures in logs; log order id + transaction_uuid on payment events.
14. **Testability:** `src/app.js` exports the app without `listen`; eSewa status check function is injectable (e.g. `esewaService.setStatusChecker(fn)` or dependency injected HTTP client) so tests can mock it; email transport can be stubbed (`NODE_ENV=test` uses `jsonTransport` or a no-op).

---

## 14. Frontend routes

| Path | Page | Access |
|---|---|---|
| `/` | Home (hero, Featured Bakes, Shop by Category, Dietary Highlights, Seasonal banner, testimonials) | public |
| `/shop` | Catalog. Query params mirror the API: `category`, `dietary`, `minPrice`, `maxPrice`, `minRating`, `search`, `sort`, `page` | public |
| `/products/:slug` | Product detail | public |
| `/cart` | Full cart page | public (guest cart) |
| `/checkout` | Checkout | customer (redirect to `/login?redirect=/checkout`) |
| `/order-confirmation/:orderId` | Thank-you page (COD and verified eSewa) | customer |
| `/payment/esewa/pay/:orderId` | Retry screen: calls initiate, auto-submits form | customer |
| `/payment/esewa/success` | Reads `?data=`, calls verify, then redirects to `/order-confirmation/:orderId` | public (works without cookie) |
| `/payment/khalti/return` | v1.3. Khalti `return_url`. Reads `pidx` (the `status` query value is shown only as a hint), calls `POST /api/payments/khalti/verify`. 200 → `/order-confirmation/:orderId`. 202 → "Still processing" + Check again. 402 → "Payment cancelled/expired" + Try again (initiate) and Switch to COD when `canPay`. 409 `ORDER_EXPIRED` → refund-due message. 409 `PAYMENT_REFUNDED` → refunded message. 400 `PAYMENT_AMOUNT_MISMATCH` → contact-us message. 502 → Retry | public (works without cookie; links that need login redirect) |
| `/payment/khalti/pay/:orderId` | v1.3. Retry screen for unpaid Khalti orders ("Pay now" on order detail): calls `POST /api/payments/khalti/initiate`, then `window.location.assign(paymentUrl)`; on failure shows the unavailable panel (Retry / Switch to COD / Pay later countdown / technical details) | customer |
| `/payment/esewa/failure` | Reads `?orderId=`, calls failure endpoint (requires login + ownership), offers "Try again" (if `canPay`) / "View order" | customer (redirect to `/login?redirect=…`) |
| `/login`, `/register` | Split-screen auth; support `?redirect=` (only relative paths starting with `/`) | guest only |
| `/forgot-password` | Request reset | guest only |
| `/reset-password/:token` | Set new password | guest only |
| `/account` | Redirects to `/account/orders` | customer |
| `/account/orders` | Order history (paginated) | customer |
| `/account/orders/:orderId` | Order detail + status timeline + cancel/reorder/pay again | customer |
| `/account/orders/:orderId/invoice` | Printable invoice (no site chrome) | customer |
| `/account/wishlist` | Wishlist | customer |
| `/account/addresses` | Address book | customer |
| `/account/profile` | Profile + change password | customer |
| `/admin` | Dashboard | admin |
| `/admin/products` | Products manager (table + add/edit drawer) | admin |
| `/admin/orders` | Orders manager (status tabs + detail drawer) | admin |
| `/admin/categories` | Categories manager | admin |
| `/admin/coupons` | Promo codes manager | admin |
| `/admin/customers` | Customers list | admin |
| `/admin/reviews` | Reviews moderation | admin |
| `/admin/settings` | **Store Settings** (v1.2). Grouped sections: Delivery & pricing, Scheduling & slots, Store info & contact, Announcements, Operations. Client-side validation mirrors §17.2, one Save button sends `PUT /api/admin/settings`, field errors map from `details[].field`, success toast, then `SettingsContext` refetches | admin |
| `/admin/orders/:orderId/slip` | Printable kitchen slip (v1.2, §17.8) | admin |
| `*` | 404 page | public |

Admins can use customer pages too; `ProtectedRoute` allows any logged-in user, `AdminRoute` requires `role === 'admin'` (a customer gets redirected to `/` with a toast; the server still enforces 403).

---

## 15. Seed data requirements (`npm run seed`)

- Wipes `users`, `categories`, `products`, `carts`, `orders`, `coupons`, `reviews` in DB `bakery-mern`, then inserts:
- Users: `admin@bakery.com` / `Admin@1234` (admin, name "Bakery Admin"); `customer@bakery.com` / `Customer@1234` (name "Ram Customer"); `sita@bakery.com` / `Customer@1234` (name "Sita Sharma"), each customer with one default Kathmandu-valley address. Passwords hashed via the model hook (use `create`/`save`, not `insertMany`, or hash manually).
- 5 categories (§3.1) with Unsplash image URLs (`publicId: ''`).
- 15 products (3 per category) with realistic NPR prices, e.g. Custom Cakes `500g` Rs. 900 / `1kg` Rs. 1,600 / `2kg` Rs. 3,000, `leadTimeHours: 48`, `allowsInscription: true`, flavors/sponges/frostings populated; breads Rs. 180–450 `leadTimeHours: 0`; pastries single Rs. 120–250 / box-of-6; cookies `250g`/`500g`; at least: 4 Eggless, 2 Vegan, 2 Gluten-Free, 2 Sugar-Free; 4 featured; 3 seasonal; at least 2 products with `stock <= 5` (to show low-stock alerts) and 1 with `stock: 0`. Images: valid `https://images.unsplash.com/photo-…?w=800` URLs, 2–3 per product, `publicId: ''`.
- Coupons: `WELCOME10` (percentage 10, `maxDiscount: 500`, `minOrderValue: 0`, expires +1 year, unlimited); `SWEET200` (flat 200, `minOrderValue: 1500`, expires +6 months, `maxUses: 500`); `EXPIRED50` (percentage 50, expired yesterday, active).
- Optional: a few Delivered orders + reviews for demo ratings (recommended so ratings/top sellers aren't empty).

---

## 16. Open Questions (defaults chosen — implement the default unless the human says otherwise)

| # | Question | Default chosen |
|---|---|---|
| Q1 | Are catalog prices VAT-inclusive or exclusive? | **Exclusive**; 13% VAT added on `subtotal − discount`; delivery fee not taxed. |
| Q2 | Delivery fee model? | Flat **Rs. 150** in Kathmandu Valley, **free when `subtotal − discount ≥ Rs. 2,000`**; delivery minimum Rs. 500. |
| Q3 | Variant-level or product-level stock? | **Product-level** daily stock (simpler admin, matches "daily stock"). Variant-level stock is a later enhancement. |
| Q4 | Guest checkout? | **No** — login required at checkout (see §1.3). |
| Q5 | Should a verified eSewa payment auto-confirm the order? | **No** — stays `Pending` (now `Paid`) until the admin confirms; customer can still cancel while `Pending` → `Refund Due`. |
| Q6 | eSewa refunds | Recorded manually: `Refund Due` → admin marks `Refunded` after refunding via eSewa merchant portal. |
| Q7 | Unpaid eSewa window | **30 minutes**, then auto-cancel. Cart is cleared at placement; customer can retry payment within the window or Reorder. |
| Q8 | Slot capacity | 10 orders per slot per fulfilment type; small race-condition overbook accepted. |
| Q9 | Business hours / closed days | Open daily; slots as in §7.3; no holiday calendar in MVP. |
| Q10 | Inscription price | Free. Candles / toppers not in MVP. |
| Q11 | Review moderation | Post-moderation (published immediately, admin can hide/delete). |
| Q12 | Daily stock reset | Manual by admin (no cron reset). |
| Q13 | eSewa status-check host | **Resolved (v1.2):** sandbox status check is `https://rc.esewa.com.np/api/epay/transaction/status/` (per eSewa docs); sandbox form stays `https://rc-epay.esewa.com.np/api/epay/main/v2/form`. Fix `server/.env` + `.env.example`. Production: `https://epay.esewa.com.np/api/epay/main/v2/form` and `https://epay.esewa.com.np/api/epay/transaction/status/`. |
| Q14 | Coupon usage on cancellation | Released (usedCount decremented) when the cancelled order had counted it. |
| Q15 | Product deletion | **Superseded (v1.2):** soft-archive if the product appears in any order; hard delete + Cloudinary cleanup only if never ordered. See §17.6. |
| Q16 | Tax-inclusive pricing | Supported by the `pricesIncludeTax` setting (default `false`, which is current behaviour). See §17.3. |
| Q17 | Category deletion with products | Blocked with `409 CATEGORY_HAS_PRODUCTS` plus a count. The admin must reassign or delete the products first. No cascade, no auto-reassign. |
| Q18 | eSewa sandbox unreachable from some networks | The client probes `GET /api/payments/esewa/gateway-status` before redirecting. If the gateway is unreachable, it offers Retry, Switch to Cash on Delivery, or Pay later. Payments are never faked. See §17.7. |
| Q19 | Khalti pidx lifetime vs order window | Khalti returns `expires_in: 1800` (30 min) per pidx. `onlinePaymentWindowMinutes` can be up to 120, so a pidx may expire before the order does. The order remains payable until `order.expiresAt`, and "Try again" creates a new pidx. Default 30 min keeps them aligned. |
| Q20 | Khalti minimum amount | Khalti requires `amount ≥ 1000` paisa (Rs. 10). Every real order exceeds this. If `total < 10`, initiate fails validation and the order is returned with `paymentUrl: null` (COD switch offered). No special UI. |
| Q21 | Khalti refunds | Recorded manually, like eSewa: `Refund Due` → admin refunds via the Khalti merchant dashboard → marks `Refunded`. No refund API call in MVP. |
| Q22 | Khalti verify without login | Allowed. The server-side lookup with our secret key is the proof, and the response exposes only an order summary. |

---

## 17. v1.2 additions: StoreSettings, eSewa gateway fallback, edge-case decisions

### 17.1 Hardcoded business-rule audit (as of 2026-12-17)

Disposition key: **SETTING** means the value moves to `StoreSettings` and admins can change it. **CONST** means it stays a server code constant, is exposed read-only through `GET /api/settings` → `limits`, and the client never hardcodes it. **ENUM** means a domain enum that stays in code on both sides.

| Rule | Current value | Where it is hardcoded (file:line) | Disposition and reason |
|---|---|---|---|
| Delivery fee | 150 | `server/src/config/business.js:6`; `server/src/services/pricing.service.js:44`; `client/src/config/business.js:6`; `client/src/pages/customer/Checkout.jsx:186` (copy "Rs. 150") | **SETTING** `deliveryFee`. Commercial lever. |
| Free-delivery threshold | 2000 | `server/src/config/business.js:7`; `server/src/services/pricing.service.js:35,44,45,54`; `client/src/config/business.js:7`; `client/src/context/CartContext.jsx:28`; `client/src/components/cart/PriceBreakdown.jsx:34` (`?? 2000`); `client/src/pages/customer/Home.jsx:78`; `client/src/pages/customer/Checkout.jsx:186` (copy "free over Rs. 2,000") | **SETTING** `freeDeliveryThreshold` (`null` = never free). Promo lever. The basis is always `taxableAmount` (§17.3). |
| VAT rate | 0.13 | `server/src/config/business.js:5`; `server/src/services/pricing.service.js:32,42,51`; `server/src/models/Order.js:64` (default); `client/src/config/business.js:5`; `client/src/context/CartContext.jsx:25`; `client/src/components/cart/PriceBreakdown.jsx:8` (`?? 0.13`); `client/src/pages/customer/account/Invoice.jsx:129` (`?? 0.13`) | **SETTING** `taxRate`. The legal rate can change. Orders snapshot it. |
| Tax inclusive/exclusive | exclusive (implicit) | `server/src/services/pricing.service.js:42` | **SETTING** `pricesIncludeTax` (default `false`). |
| Delivery minimum order | 500 | `server/src/config/business.js:8`; `server/src/services/order.service.js:78-79`; `client/src/config/business.js:8`; `client/src/pages/customer/Checkout.jsx:95,134,192` | **SETTING** `minDeliveryOrder`. |
| Serviceable cities | Kathmandu, Lalitpur, Bhaktapur | `server/src/config/business.js:9`; `server/src/models/User.js:18` (enum); `server/src/models/Order.js:55` (enum); `server/src/validators/auth.validators.js:40`; `client/src/config/business.js:9`; `client/src/components/checkout/AddressForm.jsx:16,21,59`; `client/src/pages/customer/account/Addresses.jsx:63` (copy); `client/src/pages/customer/Checkout.jsx:186` (copy) | **SETTING** `serviceableCities`. Remove the Mongoose `enum` from User and Order, and validate in services against current settings. |
| Delivery / pickup enabled | always on | (implicit) | **SETTING** `deliveryEnabled`, `pickupEnabled`. |
| eSewa / COD enabled | always on | (implicit) | **SETTING** `esewaEnabled`, `codEnabled`. Needed for the gateway outage case. |
| Minimum prep hours (lead-time floor) | 2 | `server/src/config/business.js:10`; `server/src/services/cart.service.js:112` | **SETTING** `minPrepHours`. |
| Default product lead time | 0 | `server/src/models/Product.js` (`leadTimeHours` default); `client/src/components/admin/ProductFormDrawer.jsx` (form default) | **SETTING** `defaultLeadTimeHours`. Used only as the prefill or default for new products. Each product keeps its own value. |
| Booking window | 14 days | `server/src/config/business.js:11`; `server/src/services/order.service.js:84-85`; `server/src/services/slot.service.js:35` | **SETTING** `bookingWindowDays`. |
| Delivery slots | 10:00-12:00 … 18:00-20:00 (5) | `server/src/config/business.js:12`; `server/src/validators/misc.validators.js` (`slotsFor`) | **SETTING** `deliverySlots`. Validate `timeSlot` in the service against current settings, not in static zod. |
| Pickup slots | 08:00-10:00 … 18:00-20:00 (6) | `server/src/config/business.js:13`; `server/src/validators/misc.validators.js` | **SETTING** `pickupSlots`. |
| Slot capacity | 10 | `server/src/config/business.js:14`; `server/src/services/order.service.js:91`; `server/src/services/slot.service.js:54,57` | **SETTING** `slotCapacity`. |
| Time zone | Asia/Kathmandu, +345 min | `server/src/config/business.js:3-4`; `server/src/utils/time.js`; `client/src/utils/format.js` | **CONST**. One market, no DST. Exposed as `timeZone`. |
| Store hours | "Open daily · 8:00 AM – 8:00 PM" | `client/src/components/layout/Footer.jsx:38` | **SETTING** `storeHoursText`. |
| Pickup address | "Artisan Bakery, Jhamsikhel Road, Lalitpur" | `client/src/config/business.js:19`; `server/src/services/emailTemplates.js:6`; used in `Footer.jsx:37`, `FulfillmentSummary.jsx:18`, `Invoice.jsx:46,70`, `Checkout.jsx:187,309` | **SETTING** `pickupAddress`. Orders snapshot it in `fulfillment.pickupLocation`. |
| Store name | "Artisan Bakery" | `client/src/config/business.js:20`; `server/src/config/env.js:35` (MAIL_FROM default) | **SETTING** `storeName` for display. `MAIL_FROM` stays in env. |
| Phone, email, WhatsApp, social links | none | n/a | **SETTING** `contact.*`, `social.*`. The UI hides any empty value. |
| Announcement bar | none | n/a | **SETTING** `announcement.*`. |
| Seasonal promo banner (Home) | hardcoded copy incl. "WELCOME10 … 10% off" | `client/src/pages/customer/Home.jsx:166-190` | **SETTING** `seasonalBanner.*`. Defaults are the current Home.jsx strings, verbatim. |
| Low-stock threshold | 5 | `server/src/config/business.js:17`; `server/src/models/Product.js:82` (virtual); `server/src/utils/serializers.js:34`; `server/src/services/admin.service.js:31,46`; `server/src/services/product.service.js:194,224`; `client/src/config/business.js:12`; `client/src/pages/admin/Products.jsx:49` | **SETTING** `lowStockThreshold`. Remove the Product virtual; serializers receive the threshold. Clients use `isLowStock` from the API. |
| Max inscription length | 60 | `server/src/config/business.js:18`; `server/src/models/Cart.js:15` (maxlength 60); `client/src/config/business.js:13`; `client/src/pages/customer/ProductDetail.jsx:120,181-186`; `client/src/components/admin/ProductFormDrawer.jsx:269` (copy "60 chars") | **SETTING** `inscriptionMaxLength` (10–120). Schema `maxlength` becomes the hard cap of 120, and services enforce the setting. |
| Customer cancellation statuses | `['Pending']` | `server/src/services/order.service.js:234` | **SETTING** `customerCancellableStatuses`, a subset of `Pending` and `Confirmed`. It may be empty, meaning customers cannot cancel. |
| Online payment window (eSewa; Khalti from v1.3) | 30 min | `server/src/config/business.js:20`; `server/src/services/order.service.js:158`; `client/src/pages/customer/EsewaPay.jsx:30` (copy "30-minute") | **SETTING** `onlinePaymentWindowMinutes` (renamed in v1.3 from `esewaPaymentWindowMinutes`). Copy must use `order.expiresAt` or the setting. |
| Max qty per line | 20 | `server/src/config/business.js:15`; `server/src/models/Cart.js:11`; `server/src/services/cart.service.js:259-261,392,487`; `client/src/config/business.js:10`; `client/src/components/cart/CartLine.jsx:10`; `client/src/pages/customer/ProductDetail.jsx:110`; `client/src/utils/guestCart.js:14,64` | **CONST** `MAX_LINE_QTY` (in `limits`). An abuse and fat-finger guard enforced at schema level. Not a merchandising decision. |
| Max cart lines | 30 | `server/src/config/business.js:16`; `server/src/models/Cart.js`; `client/src/context/CartContext.jsx` | **CONST** (in `limits`). Same reason. |
| Max saved addresses | 5 | `server/src/config/business.js:28`; `server/src/models/User.js:45`; `server/src/services/auth.service.js:71-72`; `client/src/pages/customer/account/Addresses.jsx:63,66`; `client/src/pages/customer/Checkout.jsx:297` | **CONST** (in `limits`). Data-size guard. |
| Order notes max | 300 | `server/src/config/business.js:19`; `client/src/config/business.js:14`; `client/src/pages/customer/Checkout.jsx` | **CONST** (in `limits`). |
| Image limits (8 images, 5 MB, MIME) | 8 / 5 MB / jpeg, png, webp | `server/src/config/business.js:22-25`; `server/src/middleware/upload.js`; `client/src/config/business.js:16-18`; `client/src/components/admin/ImageManager.jsx`; `client/src/pages/admin/Categories.jsx` | **CONST** (in `limits`). Security and infrastructure limits. |
| Password reset TTL | 30 min | `server/src/config/business.js:21`; `server/src/models/User.js:81`; `client/src/pages/customer/ForgotPassword.jsx:36` (copy) | **CONST**. Security parameter, not business policy. `limits.passwordResetTtlMinutes` feeds the copy. |
| Wishlist max, rating rounding, review lengths, product field lengths | 100, 1 dp, 10–1000, … | models and validators | **CONST**. Schema validation, not policy. Client form hints may mirror them. |
| Status transitions, enums (statuses, dietary tags, allergens, sorts) | n/a | `client/src/config/business.js:22-55`; `server/src/config/business.js:33-45` | **ENUM**. Stays in code on both sides as contract vocabulary. |
| Password / phone regex | n/a | `client/src/config/business.js:57-58`; `server/src/models/User.js:9` | **ENUM**-like validation rules. Stay in code. |

### 17.2 `StoreSettings` model (singleton)

File: `server/src/models/StoreSettings.js`. There is exactly one document, `{ key: 'default' }`. Defaults equal the v1.1 behaviour. Default values live in one place, `server/src/config/settingsDefaults.js`, which the schema defaults, the seed and the tests all import.

```js
const slotRe = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;   // "HH:MM-HH:MM", 24h
const urlOrEmpty = { type: String, trim: true, maxlength: 300, default: '',
  match: [/^(https:\/\/\S+)?$/, 'Must be an https:// URL'] };

const storeSettingsSchema = new Schema({
  key: { type: String, required: true, unique: true, default: 'default', immutable: true },

  // ── Delivery & pricing ──
  deliveryEnabled:       { type: Boolean, default: true },
  pickupEnabled:         { type: Boolean, default: true },
  deliveryFee:           { type: Number, default: 150,  min: 0, max: 5000,   validate: Number.isInteger },
  freeDeliveryThreshold: { type: Number, default: 2000, min: 0, max: 100000, validate: Number.isInteger }, // null = never free
  minDeliveryOrder:      { type: Number, default: 500,  min: 0, max: 100000, validate: Number.isInteger },
  taxRate:               { type: Number, default: 0.13, min: 0, max: 0.5 },   // fraction; max 4 decimals
  pricesIncludeTax:      { type: Boolean, default: false },
  serviceableCities:     { type: [String], default: ['Kathmandu', 'Lalitpur', 'Bhaktapur'] }, // 1–20, each 2–40 chars, unique (case-insensitive)
  esewaEnabled:          { type: Boolean, default: true },
  khaltiEnabled:         { type: Boolean, default: true },   // v1.3, public
  codEnabled:            { type: Boolean, default: true },

  // ── Scheduling & slots ──
  defaultLeadTimeHours:  { type: Number, default: 0,  min: 0, max: 168, validate: Number.isInteger },
  minPrepHours:          { type: Number, default: 2,  min: 0, max: 72,  validate: Number.isInteger },
  bookingWindowDays:     { type: Number, default: 14, min: 1, max: 60,  validate: Number.isInteger },
  deliverySlots:         { type: [String], default: ['10:00-12:00','12:00-14:00','14:00-16:00','16:00-18:00','18:00-20:00'] },
  pickupSlots:           { type: [String], default: ['08:00-10:00','10:00-12:00','12:00-14:00','14:00-16:00','16:00-18:00','18:00-20:00'] },
  slotCapacity:          { type: Number, default: 10, min: 1, max: 500, validate: Number.isInteger },

  // ── Store info & contact ──
  storeName:      { type: String, trim: true, minlength: 2, maxlength: 60, default: 'Artisan Bakery' },
  pickupAddress:  { type: String, trim: true, minlength: 5, maxlength: 200, default: 'Artisan Bakery, Jhamsikhel Road, Lalitpur' },
  storeHoursText: { type: String, trim: true, maxlength: 120, default: 'Open daily · 8:00 AM – 8:00 PM' },
  contact: {
    phone:    { type: String, trim: true, maxlength: 20, default: '' },   // ^\+?[0-9 -]{7,20}$ or ''
    email:    { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },  // email or ''
    whatsapp: { type: String, trim: true, maxlength: 20, default: '' },   // digits with optional +, used as https://wa.me/<digits>
  },
  social: { instagram: urlOrEmpty, facebook: urlOrEmpty, tiktok: urlOrEmpty },

  // ── Announcements ──
  announcement: {
    enabled:   { type: Boolean, default: false },
    text:      { type: String, trim: true, maxlength: 160, default: '' },  // required (≥ 3) when enabled
    linkUrl:   { type: String, trim: true, maxlength: 300, default: '' },  // '' | relative "/…" | https://…
    linkLabel: { type: String, trim: true, maxlength: 40, default: '' },
  },
  seasonalBanner: {
    enabled:    { type: Boolean, default: true },
    eyebrow:    { type: String, trim: true, maxlength: 40,  default: /* current Home.jsx eyebrow */ '' },
    title:      { type: String, trim: true, maxlength: 80,  default: /* current Home.jsx <h2> */ '' },
    body:       { type: String, trim: true, maxlength: 300, default: /* current Home.jsx paragraph */ '' },
    couponCode: { type: String, trim: true, uppercase: true, maxlength: 20, default: 'WELCOME10' }, // '' hides the code chip
    ctaLabel:   { type: String, trim: true, maxlength: 30,  default: 'Shop seasonal' },
    ctaUrl:     { type: String, trim: true, maxlength: 300, default: '/shop?category=seasonal-specials' },
  },

  // ── Operations ──
  lowStockThreshold:           { type: Number, default: 5,  min: 0, max: 1000, validate: Number.isInteger },
  inscriptionMaxLength:        { type: Number, default: 60, min: 10, max: 120, validate: Number.isInteger },
  customerCancellableStatuses: { type: [String], enum: ['Pending', 'Confirmed'], default: ['Pending'] },
  onlinePaymentWindowMinutes:  { type: Number, default: 30, min: 10, max: 120, validate: Number.isInteger }, // v1.3 rename of esewaPaymentWindowMinutes; applies to eSewa AND Khalti

  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });
```
The frontend engineer gives the backend engineer the exact current Home.jsx seasonal-banner strings, and those become the `seasonalBanner` defaults in `settingsDefaults.js`.

**Cross-field rules.** These are enforced in the zod schema for `PUT`; a violation returns `400 VALIDATION_ERROR` with `details[].field`.
- At least one of `deliveryEnabled` / `pickupEnabled` must be true, and at least one of `esewaEnabled` / `khaltiEnabled` / `codEnabled` (v1.3).
- Slots: each list has 1–12 entries, each matching `slotRe`, start < end, and minimum duration 30 min. Entries are unique, and the server sorts them by start time. Within a list they must not overlap: `end(i) <= start(i+1)`.
- `taxRate` has at most 4 decimal places. The UI edits it as a percentage (13) and sends `0.13`.
- `announcement.enabled === true` requires `announcement.text` to be at least 3 characters. `linkLabel` is required if `linkUrl` is set. `linkUrl` and `seasonalBanner.ctaUrl` must be `''`, a relative path starting with a single `/`, or `https://…`.
- `seasonalBanner.enabled === true` requires a `title`.
- `serviceableCities` needs 1–20 unique names (case-insensitive) when `deliveryEnabled` is true, and may be empty otherwise.

**Public vs admin-only.**
- `GET /api/settings` returns everything except: `key`, `_id`, `updatedBy`, `createdAt`, `lowStockThreshold` and `slotCapacity`. Those two stay internal; customers get `isLowStock` and slot `remaining` from the API.
- `GET /api/settings` also adds the read-only `timeZone` and `limits` blocks.
- `GET`/`PUT /api/admin/settings` returns the full document, plus `limits` and `timeZone`.

**Service and cache.** `server/src/services/settings.service.js`:
- `getSettings()` returns a plain lean object.
  - The first call upserts the default document (`findOneAndUpdate({ key: 'default' }, { $setOnInsert: defaults }, { upsert: true, new: true })`).
  - The result is cached in process memory for **30 s**.
- `updateSettings(patch, adminId)`:
  - validates the merged result against the cross-field rules;
  - saves it, setting `updatedBy`;
  - **invalidates the cache immediately**, then returns the new object.
- `invalidateSettingsCache()` is exported for tests. With a single API process, the admin sees changes instantly and other readers within 30 s at most.
- Every pricing, slot, cart, order, cancel, low-stock, inscription and address-city check reads `await getSettings()` once per request and passes it down.

**Pure pricing.** The signature is `computePricing({ lines, coupon, fulfillmentType, settings })`, and it must not do I/O. Tests pass explicit settings objects.

**Snapshot rule.** Changing settings never changes existing orders. An order stores everything needed to render it, its invoice and its kitchen slip:
- `pricing.{subtotal, discount, taxableAmount, taxRate, pricesIncludeTax, tax, deliveryFee, total}`
- `fulfillment.{type, scheduledDate, timeSlot, address | pickupLocation}`, with **new** field `fulfillment.pickupLocation` set to the `pickupAddress` snapshot for pickup orders
- `expiresAt`, computed once at creation
- item snapshots, now **also** with `dietaryTags` and `allergens` (§17.8)

Existing orders whose `timeSlot` is no longer in the slot list stay valid; capacity counts match the exact slot string. **Action-time policies** use the settings current at the moment of the action: customer cancellation statuses, `codEnabled` for switch-to-COD, and city serviceability at checkout. Old orders with no `pickupLocation` fall back to the current setting when displayed.

**Client rule (replaces SPEC §3 "frontend mirrors").** `client/src/config/business.js` must lose every business number and policy listed as SETTING or CONST above: `TAX_RATE`, `DELIVERY_FEE`, `FREE_DELIVERY_THRESHOLD`, `MIN_DELIVERY_ORDER`, `DELIVERY_CITIES`, `MAX_LINE_QTY`, `MAX_CART_LINES`, `LOW_STOCK_THRESHOLD`, `INSCRIPTION_MAX`, `ORDER_NOTES_MAX`, `MAX_ADDRESSES`, `MAX_PRODUCT_IMAGES`, `MAX_UPLOAD_BYTES`, `ALLOWED_IMAGE_MIME`, `PICKUP_LOCATION`, `BAKERY_NAME`.
- Only enums, sort labels, `allowedNextStatuses`, regex rules and `TIME_ZONE` may remain.
- **No numeric fallbacks.** Settings-dependent UI shows a skeleton until `SettingsContext` has loaded. If loading fails: Checkout shows an `ErrorState` with Retry, and the announcement bar, footer contact block and Home banner simply don't render.
- Price numbers always come from the server `pricing` object (`PricedCart` / `Order`); only copy text comes from settings.
- `SettingsContext` refetches on window focus (throttled to 60 s) and right after an admin save.
- After the refactor, grepping `/client/src` for `0.13`, `2000`, `2,000`, `150`, `500`, `Jhamsikhel` and `8:00 AM` must find nothing outside tests.

### 17.3 Pricing with settings (replaces the constants in §6)

```
lineTotal_i   = variant.price_i × quantity_i
subtotal      = Σ lineTotal_i
discount      = couponDiscount(subtotal)                    (unchanged)
taxableAmount = subtotal − discount                         ← single basis for free delivery AND delivery minimum
if !pricesIncludeTax:  tax = Math.round(taxableAmount × taxRate);            goodsTotal = taxableAmount + tax
if  pricesIncludeTax:  tax = Math.round(taxableAmount × taxRate / (1 + taxRate)); goodsTotal = taxableAmount
deliveryFee   = type === 'delivery'
                  ? (freeDeliveryThreshold !== null && taxableAmount >= freeDeliveryThreshold ? 0 : deliveryFee)
                  : 0
total         = goodsTotal + deliveryFee
amountToFreeDelivery = delivery && freeDeliveryThreshold !== null ? max(0, freeDeliveryThreshold − taxableAmount) : 0
```
- With default settings (`pricesIncludeTax: false`) the results are identical to v1.1, so the worked example still totals 1,981.
- eSewa mapping:
  - exclusive: `amount = taxableAmount`, `tax_amount = tax`
  - inclusive: `amount = taxableAmount − tax`, `tax_amount = tax`
  - always: `product_delivery_charge = deliveryFee`, `product_service_charge = 0`
  - The invariant `amount + tax_amount + 0 + delivery = total_amount` holds either way.
- `PricedCart.pricing` and `Order.pricing` gain `pricesIncludeTax` (boolean). `freeDeliveryThreshold` may be `null`.
- The Order `pre('validate')` total check becomes `total === (pricesIncludeTax ? taxableAmount : taxableAmount + tax) + deliveryFee`.

### 17.4 Fulfilment and payment toggles
- Placing an order with a disabled fulfilment type → `400 FULFILLMENT_UNAVAILABLE`. With a disabled payment method → `400 PAYMENT_METHOD_UNAVAILABLE`.
- Delivery to a city not in `serviceableCities` → `400 CITY_NOT_SERVICEABLE`.
  - This is checked at checkout for saved and inline addresses alike.
  - Saving an address also requires a currently serviceable city (`400 VALIDATION_ERROR` on `city`).
  - Already-saved addresses in removed cities stay stored but are flagged `serviceable: false` in `GET /auth/addresses`.
- `GET /orders/slots` for a disabled type → `400 FULFILLMENT_UNAVAILABLE`.

### 17.5 Cart line identity (normative for server cart, guest cart, merge, quote and reorder)
- Line key = `productId | variantId | flavor | sponge | frosting | normalizedInscription`.
- Option strings are trimmed; a missing value equals `''`.
- `normalizedInscription = inscription.trim().replace(/\s+/g, ' ')`. It stays **case-sensitive** because the exact text is piped on the cake. The normalized form is what gets stored and displayed.
- Same key → quantities merge (capped at `MAX_LINE_QTY`). Any difference (variant, flavor, sponge, frosting or inscription text) → separate lines. Two 1 kg chocolate cakes reading "Happy Birthday Aama" and "Happy Birthday Ram" are two lines.
- The client `guestCart.js` must use the identical normalization and key, so its lines match the server's after merge.
- Reorder adds each order line under the same key rule. It merges into an existing identical line and never collapses lines that differ.

### 17.6 Deletion rules
- **Category delete:** blocked when any product, including archived ones, references the category → `409 CATEGORY_HAS_PRODUCTS` with `details: [{ field: 'products', count, archivedCount, message }]`. This replaces `CATEGORY_IN_USE`. The admin UI shows the count and links to `/admin/products?category=<id>` so products can be reassigned.
- **Product delete (`DELETE /products/:id`):**
  - If `Order.exists({ 'items.product': id })`, the product is **soft-archived**: `isArchived: true`, `archivedAt: now`, `isActive: false`, `isFeatured: false`. Images are **kept** on Cloudinary because order snapshots and invoices reference the image URLs. Reviews are kept but stop showing publicly, since the product page returns 404. The product is pulled from all wishlists. Response `200` with `data.archived: true`.
  - Otherwise it is **hard-deleted**, as in v1.1: Cloudinary assets destroyed, reviews deleted, wishlists pulled. Response `data.archived: false`.
- **Archived products:**
  - excluded from every public listing, detail page (404), search, related products, featured items and the slot lead-time calculation;
  - unavailable in cart, quote, merge and reorder (`PRODUCT_UNAVAILABLE`);
  - excluded from low-stock counts and alerts, and excluded from the admin products list unless `status=archived`;
  - restorable with `PATCH /products/:id/restore`, which sets `isArchived: false` and leaves `isActive: false` so the admin re-activates explicitly;
  - fully editable, including the category, which lets the admin reassign them before deleting a category.
- Product schema additions: `isArchived: { type: Boolean, default: false }`, `archivedAt: { type: Date, default: null }`, and index `{ isArchived: 1, isActive: 1 }`.
- Order history, invoices and kitchen slips render **only from order snapshots** and never require the product to exist.

### 17.7 eSewa gateway reachability and switch-to-COD
- **Probe:** `GET /api/payments/esewa/gateway-status` (public).
  - The server opens a TLS/HTTPS connection to the origin of `ESEWA_GATEWAY_URL` with an HTTPS `HEAD` (falling back to `GET`) and a **4 s timeout**.
  - **Any** HTTP response, even 4xx or 405, means `reachable: true`. A connect timeout, DNS failure, refused connection or TLS error means `reachable: false`.
  - The result is cached in memory for **60 s**, whether reachable or not. `?refresh=true` bypasses the cache, but the server probes at most once every 10 s.
  - The probe function is injectable (`setGatewayProbe(fn)`) for tests. Tests must never hit the network.
- `payment` objects (from order create and initiate) gain `gatewayReachable: true | false | null`. This is the cached probe result only, or `null` if there is no cached result, and the server never waits on a probe to fill it. The client still calls gateway-status before submitting.
- **Client flow** on `/checkout` (eSewa) and `/payment/esewa/pay/:orderId`:
  1. Call gateway-status.
  2. `reachable: true` → auto-submit the hidden form, as today.
  3. `reachable: false` → do **not** navigate. Show a friendly panel: "eSewa's test gateway (`<host>`) isn't reachable from your network right now. Your order is saved." It offers:
     - **Retry check**, with `refresh=true`;
     - **Switch this order to Cash on Delivery**, which calls switch-to-COD; hide this option if `codEnabled` is false;
     - **View order / pay later**, showing a live countdown to `order.expiresAt`;
     - a collapsed "Technical details" block with host, `checkedAt` and `message`.
  4. The probe request itself fails (network error or 5xx from our API) → treat the gateway as unknown. Show the same panel with a secondary **Continue to eSewa anyway** button that submits the form.
- **Switch to COD** (`POST /api/orders/:id/switch-to-cod`, owner only):
  - v1.3: allowed for unpaid **eSewa or Khalti** orders (claim filter uses `paymentMethod: { $in: ['eSewa', 'Khalti'] }`; the history note names the original method, e.g. "Payment method switched from Khalti to Cash on Delivery"). Late Khalti `Completed` after a switch flips the order back to `Khalti` / `Paid` exactly like eSewa.
  - Allowed only when `paymentMethod: 'eSewa'`, `isPaid: false`, `status: 'Pending'`, `expiresAt > now` and `codEnabled`.
  - Claim the order atomically with `findOneAndUpdate({ _id, user, paymentMethod: 'eSewa', isPaid: false, status: 'Pending', expiresAt: { $gt: now } }, { $set: { paymentMethod: 'COD', paymentStatus: 'Pending', expiresAt: null } })`.
  - Then run the **COD stock path**: atomic per-product decrement with rollback, then set `stockDecremented: true`.
  - If stock fails, revert the claim (restore `paymentMethod: 'eSewa'` and the original `expiresAt`) and return `409 INSUFFICIENT_STOCK`.
  - Then count coupon usage. A failed coupon increment is ignored, because the price was already agreed. Set `couponCounted: true` on success.
  - Push history `{ status: 'Pending', byRole: 'customer', note: 'Payment method switched from eSewa to Cash on Delivery' }` and send the COD `orderConfirmation` email.
  - Pricing is unchanged. `esewa.*` history fields are kept for the audit trail.
- **Late eSewa success after a switch:** `/verify` or `/status` finds a COMPLETE payment for an order that is now COD. The server then sets `paymentMethod: 'eSewa'`, `isPaid: true`, `paymentStatus: 'Paid'`, `paidAt`, plus the `esewa.*` refs. Stock and coupon are **not** decremented again (`stockDecremented` / `couponCounted` are already true). It pushes a history note and returns `200`. More generally, the verify winner decrements stock only if `!stockDecremented` and counts the coupon only if `!couponCounted`.

### 17.8 Kitchen slip (admin, baker-facing)
- Client-only print view at `/admin/orders/:orderId/slip`, opened from the admin order drawer with a "Print kitchen slip" button. Data comes from `GET /api/orders/:id`. Layout has no site chrome, is sized for A5/A6 and uses large type.
- Contents, in order:
  1. Order number, large.
  2. **Delivery** or **Pickup** badge.
  3. Due date and slot, large, e.g. "Thu 17 Dec · 16:00–18:00".
  4. Customer name and phone.
  5. One block per item: quantity × name, **variant / weight**, flavor, sponge, frosting, **dietary tags as bold badges** (e.g. EGGLESS), allergens, and the **inscription in very large type inside a bordered box**, or "No inscription".
  6. Order notes, highlighted.
  7. For delivery: area and city plus the landmark.
  8. Payment line: "COD — collect Rs. X" or "Paid (eSewa)".
  9. Printed-at timestamp.
- **No prices** appear except the COD amount to collect.
- Order item snapshot additions: `dietaryTags: [String]` and `allergens: [String]`, copied from the product at placement. Older orders without them show "—".



---

## 18. v1.3 additions: Khalti KPG-2 (Web Checkout) as a second online payment method

This section records the design decisions of 2026-12-17. eSewa is unchanged.

### 18.1 Facts and environment
- Khalti docs: <https://docs.khalti.com/khalti-epayment/>. Sandbox API base is `https://dev.khalti.com/api/v2/`; production is `https://khalti.com/api/v2/`. The sandbox checkout page is `https://test-pay.khalti.com/?pidx=…`.
- Authentication header: `Authorization: Key <KHALTI_SECRET_KEY>` (server only, never sent to the client, never logged).
- New env vars:
  - `KHALTI_SECRET_KEY`: the dev value is Khalti's published sandbox sample key. `.env.example` gets an empty value with a comment pointing to test-admin.khalti.com.
  - `KHALTI_BASE_URL`: default `https://dev.khalti.com/api/v2/`.
- Derived URLs: `return_url = ${CLIENT_URL}/payment/khalti/return`, `website_url = ${CLIENT_URL}/`.
- Sandbox test payer (entered by the human tester, never by code): Khalti ID `9800000000`–`9800000005`, MPIN `1111`, OTP `987654`.
- Money: Khalti works in **paisa**, so `amount = order.pricing.total × 100` (integer). Khalti's minimum is 1000 paisa.

### 18.2 Settings changes (`StoreSettings`, §17.2)
- New `khaltiEnabled: Boolean`, default `true`, **public**.
- Cross-field rule: at least one of `esewaEnabled` / `khaltiEnabled` / `codEnabled` must be true.
- `esewaPaymentWindowMinutes` is renamed to **`onlinePaymentWindowMinutes`** (default 30, range 10–120) and applies to eSewa and Khalti.
  - Migration on load: if the stored document has `esewaPaymentWindowMinutes` and no `onlinePaymentWindowMinutes`, `getSettings()` copies the value across, saves, and `$unset`s the old field.
  - `PUT` accepts `onlinePaymentWindowMinutes`, and also the old key `esewaPaymentWindowMinutes` as a deprecated alias mapped to it. If both are sent, the new key wins. The alias is never returned in responses.
- `khaltiEnabled: false` → placing a Khalti order or calling Khalti initiate returns `400 PAYMENT_METHOD_UNAVAILABLE`. Verify still works, so a customer who already paid is never blocked.

### 18.3 Order placement with `paymentMethod: "Khalti"`
1. Placement behaves like eSewa (§8):
   - stock **availability check only**, with no decrement;
   - `expiresAt = now + onlinePaymentWindowMinutes`;
   - the cart is cleared;
   - stock and coupon usage are claimed only when a verified payment arrives.
2. After the order is created, the server calls Khalti `POST epayment/initiate/` with:
   - `return_url`, `website_url`;
   - `amount = total × 100`;
   - `purchase_order_id = ${orderNumber}-K${attempt}` (attempt starts at 1, e.g. `BK-261216-7QK2M-K1`);
   - `purchase_order_name = "Artisan Bakery order ${orderNumber}"`;
   - `customer_info = { name, email, phone }` from the user, omitting phone if empty;
   - `merchant_order_id = order._id`;
   - `amount_breakdown`, in paisa, with zero lines omitted. Its sum **must** equal `amount`:
     - `{ label: "Goods (after discount)", amount: goods × 100 }`, where `goods = taxableAmount` when prices exclude tax, or `taxableAmount − tax` when they include it;
     - `{ label: "VAT 13%", amount: tax × 100 }`, with the label using the snapshotted rate;
     - `{ label: "Delivery", amount: deliveryFee × 100 }`.
3. On success, store:
   - `khalti.pidx`, `khalti.paymentUrl`, `khalti.expiresAt` (Khalti's `expires_at`);
   - `khalti.attempt = 1`;
   - a push to `khalti.attempts` of `{ pidx, purchaseOrderId }`.

   Response: `201 { order, payment: { method: "Khalti", paymentUrl, pidx, expiresAt } }`. The client calls `window.location.assign(paymentUrl)`.
4. **Initiate failure** (timeout after 10 s, network error, 5xx, 401, 400 validation): **keep the order** (`status: Pending`, `paymentStatus: Pending`) and still return `201`, with `payment: { method: "Khalti", paymentUrl: null, error: { code: "PAYMENT_GATEWAY_UNAVAILABLE", message } }`.
   - The order is never lost.
   - The client shows the unavailable panel: Retry (calls `/payments/khalti/initiate`), Switch to COD (if `codEnabled`), View order / pay later with a countdown to `order.expiresAt`, and a technical-details block.
   - The Khalti error body is logged server-side; the client sees only a safe message.

### 18.4 Re-initiate (`POST /api/payments/khalti/initiate`)
- Owner only. The order must be a Khalti order, unpaid, `status: Pending`, within its window, and `khaltiEnabled` must be on.
- Each call makes a new attempt: `attempt + 1`, a new `purchase_order_id` (`…-K2`, `-K3`), and a new pidx. Previous pidx values stay in `attempts`.
- Resets `paymentStatus` from `Failed` to `Pending`. Does **not** extend `order.expiresAt`.
- Error precedence mirrors eSewa initiate.

### 18.5 Verification (`POST /api/payments/khalti/verify { pidx }`)
- **No auth required.** The server-side lookup is the proof.
- Callback query parameters (`status`, `amount`, `transaction_id`, …) are **never trusted**; only the lookup counts.

Steps:
1. Find the order by `khalti.pidx` **or** `khalti.attempts.pidx`. None → `404 ORDER_NOT_FOUND`.
2. If `order.isPaid` → `200 { alreadyProcessed: true, order }` **without** calling Khalti.
3. Call `POST epayment/lookup/ { pidx }` (10 s timeout).
   - Khalti may return `Expired` / `User canceled` with **HTTP 400** and the normal body. Treat that as a status, not a transport error.
   - `400 { detail: "Not found." }`, a timeout, a network error, a 5xx or a 401 → `502 PAYMENT_GATEWAY_UNAVAILABLE`, with the order unchanged.
4. Record `khalti.lookupStatus` (and `transactionId` when present) whatever the outcome.
5. Map the lookup `status`:

| Lookup `status` | Result |
|---|---|
| `Completed` and `total_amount === total × 100` | Atomic claim `{ _id, isPaid: false }` → `isPaid: true`, `paidAt`, `paymentStatus: "Paid"`, `expiresAt: null`, `khalti.transactionId`, `khalti.mobile`. The **winner only** then decrements stock if `!stockDecremented` (shortfall handling as in §8), counts the coupon if `!couponCounted`, adds a history note "Khalti payment verified (txn …)", and sends the confirmation email. → `200 { alreadyProcessed: false, order }`. A lost race → `200 alreadyProcessed: true`. |
| `Completed`, amount differs | Do **not** mark paid. Log at error level with orderId, pidx, both amounts. → `400 PAYMENT_AMOUNT_MISMATCH`. |
| `Completed` on an order already `Cancelled` (auto-expired, or cancelled) | Mark `isPaid: true`, `paidAt`, `paymentStatus: "Refund Due"`, keep `Cancelled`, no stock or coupon side effects → `409 ORDER_EXPIRED` (same as eSewa §8.1). |
| `Completed` on an order switched to COD | Flip back to `paymentMethod: "Khalti"`, mark Paid, no second stock or coupon claim (flags are already true) → `200`. |
| `User canceled`, `Expired` | `paymentStatus: "Failed"` (if not paid). The order stays `Pending` and payable while `expiresAt > now` → `402 PAYMENT_NOT_COMPLETE` with `details[0] = { orderId, khaltiStatus, canPay }` (orderId lets the return page offer Try again / Switch to COD). |
| `Pending`, `Initiated` | No change (hold, not paid) → `202 { khaltiStatus, message: "Payment is still processing" }`. |
| `Refunded`, `Partially Refunded` | No change to `isPaid` → `409 PAYMENT_REFUNDED`. |

### 18.6 Everything else treats Khalti like eSewa
- **Expiry job:** cancels unpaid **eSewa, Khalti or Stripe** (v1.5) orders past `expiresAt`.
- **`canPay`:** `paymentMethod ∈ {eSewa, Khalti, Stripe} (v1.5) && !isPaid && status === "Pending" && expiresAt > now`.
- **Cancellation:** cancelling a paid Khalti (or Stripe) order → `Refund Due`; admin `mark-refunded` works the same way.
- **switch-to-COD** (§17.7) applies to unpaid eSewa, Khalti or Stripe orders.
- **Unchanged:** reorder, invoices, emails (confirmation sent on verified Khalti payment), dashboard revenue (`paymentStatus: "Paid"`), customer totals.
- **Admin:**
  - the orders filter accepts `paymentMethod=Khalti` (and `Stripe`), and `paymentBreakdown` gains a `Khalti` key (and `Stripe`);
  - the order drawer shows pidx, transaction ID, payer mobile and the last lookup status;
  - Store Settings gains the `khaltiEnabled` toggle and the renamed window field.
- **Kitchen slip:** shows "Paid (Khalti)" / "Paid (Card)".
- **Testability:** the Khalti HTTP client is injectable (`setKhaltiClient(fn)`, or `jest.spyOn(khaltiService, 'initiate' | 'lookup')`). Tests never hit the network.
- **Checkout UI:** the payment selector shows "Pay with eSewa", "Pay with Khalti" and "Cash on Delivery" according to the settings toggles. Text labels only.
- **eSewa only:** the gateway-status probe is not used for Khalti. Khalti's initiate call is itself the reachability check.

---

## 19. v1.4 additions: email verification, order-email and eSewa switches

Overrides earlier sections where they conflict.

- **Email verification** (US-A7, §11, §12.1): `isEmailVerified` is false at signup; register sends the verification email in place of the welcome email; `POST /auth/verify-email/:token` and `POST /auth/resend-verification` are specified in API_CONTRACT §4.8A–4.8B; error `VERIFY_TOKEN_INVALID`. A successful password reset also verifies the email. Unverified customers can sign in but cannot place an order (`403 EMAIL_NOT_VERIFIED`). Seeded users are verified.
- **`ORDER_EMAILS_ENABLED`** (env, boolean): default false; when `NODE_ENV=test` and unset, true. When false, order confirmation and status-update emails are not queued, sent or logged (at most one startup log line). Auth emails always go out. Kept off to preserve the Mailtrap sandbox quota.
- **`ESEWA_ENABLED`** (env, boolean): default false; when `NODE_ENV=test` and unset, true. `esewaAvailable` = this value. The effective `esewaEnabled` = stored setting AND `esewaAvailable`, used wherever the toggle is enforced and in public and admin settings output; the stored value is never modified. When unavailable, new eSewa orders and `/payments/esewa/initiate` are refused as if the admin toggle were off; verify, status and failure for existing orders keep working; `PUT /admin/settings` ignores `esewaEnabled`; the "at least one payment method" rule uses effective values; `ESEWA_SECRET_KEY` is required at startup only when `ESEWA_ENABLED` is true.
- **Client:** when `esewaEnabled` is false no customer-facing page offers or mentions eSewa (checkout option omitted, default method is the first enabled one, nothing shown before settings load, footer and copy mention Khalti instead); Store Settings hides the eSewa toggle when `esewaAvailable` is false; existing eSewa orders still display their method, and unpaid ones offer switching to Cash on Delivery instead of paying. A reminder banner prompts unverified users to confirm their email and resend the link.

---

## 20. v1.5 additions: Stripe Checkout (test mode) as a third online payment method

Stripe is treated everywhere exactly like Khalti (§18.6): the `Stripe` value is added to the payment-method enums and to every place that lists Khalti (admin order filter, payment breakdown, unpaid-order expiry job, "Confirmed needs payment", switch-to-COD, `canPay`, refund-due). HTTP shapes: `API_CONTRACT.md` §12B.

- **Env / settings:** `STRIPE_SECRET_KEY` (default empty). `stripeAvailable` = key present; `stripeTestMode` = key starts with `sk_test_` or `rk_test_`. Setting `stripeEnabled` (default true); the effective value = stored AND `stripeAvailable`, exposed in public and admin settings like eSewa (§19). `PUT /admin/settings` ignores `stripeEnabled` while unavailable; the "at least one payment method" rule uses effective values.
- **Flow:** the order is created first, then a hosted Checkout Session is created (card only, NPR, `total × 100`, expires no earlier than 31 minutes from now, as Stripe's minimum is 30). The customer returns to `/payment/stripe/return`; verification retrieves the session from Stripe and trusts only that: complete + paid + currency `npr` + amount `total × 100` + matching order id. Anything else is never marked paid. Finalization is idempotent and shares the Khalti rules (stock and coupon once, late payment → Refund Due, paid after switch-to-COD handled as for Khalti).
- **Order data:** `order.stripe` = `sessionId` (unique partial index), `url` (never serialized), `expiresAt`, `attempt`, `attempts[]`, `paymentIntentId`, `status`, `verifiedAt`. Customers see `{ sessionId, paymentIntentId, status }`; admins also see `attempts` and `verifiedAt`.
- **Tests:** the Stripe client is swappable (`setStripeClient(fake)` / `resetStripeClient()`); under `NODE_ENV=test` the default client always fails and never touches the network.
- **Client:** checkout offers "Pay by card" (label "Card (Stripe)" elsewhere) first and as the default when enabled, hidden when `stripeEnabled` is false, with the subtext "Visa, Mastercard and more, on Stripe's secure page". In test mode a "Test mode" badge and the note "No real money is charged" are shown. Routes: `/payment/stripe/pay/:orderId` (retry hand-off) and `/payment/stripe/return` (`session_id` → verify → order confirmation; `cancelled=1` → "Payment cancelled" with "Try again" / "Switch to Cash on Delivery"; handles 402, 502 with retry, `alreadyPaid`). Admin: order filter, drawer with payment intent id and "Check Stripe status", dashboard payment mix, Store Settings toggle (hidden with the hint "Add STRIPE_SECRET_KEY to turn on card payments" when unavailable). Order detail, confirmation and invoice show "Card"; the footer mentions card when enabled.
