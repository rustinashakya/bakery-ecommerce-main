# Artisan Bakery — MERN E-Commerce

A full-stack online store and admin dashboard for an artisan bakery, built with **MongoDB, Express, React (Vite) and Node.js**.

Customers browse cakes, breads and pastries, personalise cakes (flavour, sponge, frosting, inscription), pick a delivery or pickup slot, and pay by **card (Stripe)**, **Khalti** or **Cash on Delivery**. An **eSewa** integration is included but switched off by default. Admins manage products, orders, categories, promo codes, customers, reviews and store settings from a dashboard with sales charts. All prices are in Nepali Rupees (**NPR, Rs.**).

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Prerequisites](#prerequisites)
5. [Quick start](#quick-start)
6. [Environment variables (.env)](#environment-variables-env)
7. [Getting the third-party keys](#getting-the-third-party-keys)
8. [Seeded accounts and data](#seeded-accounts-and-data)
9. [Payments: Stripe, Khalti and eSewa test modes](#payments-stripe-khalti-and-esewa-test-modes)
10. [Store settings](#store-settings)
11. [Business rules](#business-rules)
12. [Running tests](#running-tests)
13. [npm scripts](#npm-scripts)
14. [API overview](#api-overview)
15. [Security](#security)
16. [Deploying to production](#deploying-to-production)
17. [Troubleshooting](#troubleshooting)

---

## Features

**Customers**
- Shop with category filters, search, dietary tags (eggless, vegan, gluten-free…), sorting and pagination.
- Product pages with image gallery, size/weight variants, reviews and ratings.
- Cake customisation: flavour, sponge, frosting and a custom inscription.
- Guest cart (kept in the browser) that merges into the account cart on login.
- Wishlist.
- Checkout with delivery or pickup, 2-hour time slots, saved addresses and promo codes.
- Pay by card (Stripe), Khalti or Cash on Delivery (eSewa can be switched on). Unpaid online orders can be retried, switched to Cash on Delivery or paid later within the payment window.
- Order history, order status timeline, printable invoice, cancel while pending.
- Account: email verification link at signup (needed before the first order), profile, addresses, password change, forgot/reset password by email.

**Admins**
- Dashboard with revenue, order counts, top products, payment breakdown and low-stock alerts.
- Products: create and edit with variants and customisation options. Upload, reorder and delete images on Cloudinary. A product that already appears in orders is archived instead of deleted.
- Orders: filter by status, payment method and date. Advance the status, mark Cash on Delivery orders as paid, print a kitchen slip.
- Categories, promo codes (percentage or flat, minimum order, usage limits, start and end dates), customers, review moderation.
- **Store Settings**: delivery fees, VAT, time slots, payment methods on/off, announcement bar, seasonal banner and more. No code change needed.

**Emails**: email verification, password reset, order confirmation and order status updates. Order emails are off by default (`ORDER_EMAILS_ENABLED`). In development all emails go to Mailtrap.

---

## Tech stack

| Layer | Technology |
|---|---|
| Database | MongoDB with Mongoose |
| API | Node.js 18+ (tested on Node 24), Express 5, zod validation, JWT in HTTP-only cookies, bcryptjs, helmet, express-rate-limit |
| Frontend | React 19 + Vite 7, React Router, Tailwind CSS v4, axios, react-hook-form, recharts, lucide-react |
| Payments | Stripe Checkout, Khalti KPG-2, eSewa ePay v2 (HMAC-SHA256 signed) |
| Media | Cloudinary |
| Email | Nodemailer + Mailtrap (development) |
| Tests | Jest + Supertest (server), Vitest + React Testing Library (client) |

---

## Project structure

```
bakery-mern/
├── render.yaml              # Free hosting setup (Render Blueprint)
├── docs/
│   ├── SPEC.md              # Product spec: features, data models, business rules
│   └── API_CONTRACT.md      # Every endpoint: method, path, auth, request, response, errors
├── server/                  # Express API
│   ├── server.js            # Entry point
│   ├── seed/                # Demo data + seed script
│   ├── src/
│   │   ├── app.js           # Express app (middleware, routes, error handler)
│   │   ├── config/          # env, db, mailer, business defaults
│   │   ├── models/          # Mongoose schemas
│   │   ├── services/        # Business logic (pricing, cart, orders, payments, email…)
│   │   ├── controllers/     # Request handlers
│   │   ├── routes/          # Route definitions
│   │   ├── middleware/      # auth, validation, uploads, rate limits, errors
│   │   ├── validators/      # zod schemas
│   │   └── utils/
│   ├── tests/               # Jest + Supertest suites
│   └── .env.example
└── client/                  # React app (Vite)
    ├── src/
    │   ├── api/             # axios client + API calls
    │   ├── context/         # Auth, Cart, Wishlist, Settings, Toast
    │   ├── components/      # UI, layout, product, cart, checkout, admin
    │   ├── pages/           # customer/ and admin/ pages
    │   ├── routes/          # Protected / admin / guest route guards
    │   └── hooks/ utils/ config/
    ├── tests/               # Vitest suites
    └── .env.example
```

---

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 18 or newer (20+ recommended) | Includes npm. |
| MongoDB | 6.0 or newer | A local standalone server is fine; no replica set is needed. A MongoDB Atlas connection string also works. |
| Git | any | |

You also need free accounts for **Cloudinary** (product images) and **Mailtrap** (to catch emails in development); see [Getting the third-party keys](#getting-the-third-party-keys). eSewa and Khalti both have public sandbox keys, so you can try payments without an account.

---

## Quick start

```bash
# 1. Clone
git clone <your-repo-url> bakery-mern
cd bakery-mern

# 2. Server
cd server
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
#   → open server/.env and fill in the values (see the next section)
npm install
npm run seed                  # creates demo users, products, orders, promo codes

# 3. Client (in a second terminal, from the bakery-mern folder)
cd client
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
npm install

# 4. Run both (each in its own terminal)
cd server && npm run dev      # API → http://localhost:5000   (health check: /api/health)
cd client && npm run dev      # Web → http://localhost:5173
```

Open **http://localhost:5173** and sign in with one of the [seeded accounts](#seeded-accounts-and-data).

> **Heads-up:** `npm run seed` **deletes everything** in the database named in `MONGODB_URI` before inserting the demo data. Don't run it against a database you want to keep.

---

## Environment variables (.env)

There are two `.env` files, one in `server/` and one in `client/`. Each folder has a `.env.example` that lists every variable. Copy it to `.env` and fill it in.

- `.env` files are **git-ignored**. Never commit them: the server one holds secrets.
- When you add a variable to the code, add it to the matching `.env.example` too, with an empty or safe value.
- After changing `server/.env`, restart the server; nodemon doesn't reload on `.env` changes. After changing `client/.env`, restart `npm run dev` in `client/`.

### `server/.env`

#### Server

| Variable | Required | Example | What it does |
|---|---|---|---|
| `PORT` | no | `5000` | Port the API listens on. |
| `NODE_ENV` | no | `development` | `development`, `production` or `test`. In `production`, cookies become `Secure` + `SameSite=None` and error responses hide stack traces. |
| `CLIENT_URL` | **yes** | `http://localhost:5173` | The frontend's URL, with no trailing slash. Used for CORS (only this origin may call the API with cookies) and for links in emails and payment return URLs. |
| `TRUST_PROXY` | no | `false` | Set to `true` (or the number of proxies) only when the API runs behind a reverse proxy or load balancer, so rate limiting sees the real client IP. |
| `SEED_IF_EMPTY` | no | `false` | When `true`, a completely empty database is filled with the demo store at startup. Existing data is never touched. |
| `SEED_ADMIN_PASSWORD` | with `SEED_IF_EMPTY` in production | — | Password for the seeded admin, replacing the published default. **Secret.** |

#### Authentication

| Variable | Required | Example | What it does |
|---|---|---|---|
| `JWT_SECRET` | **yes** | 64 random hex characters | Signs login tokens. Use a long random value and keep it secret. Changing it logs everyone out. |
| `JWT_EXPIRE` | no | `7d` | How long a login lasts (`1h`, `7d`, `30d`…). |

Generate a strong `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

#### Database

| Variable | Required | Example | What it does |
|---|---|---|---|
| `MONGODB_URI` | **yes** | `mongodb://127.0.0.1:27017/bakery-mern` | Main database. For Atlas, use `mongodb+srv://<user>:<password>@<cluster>/bakery-mern`. |
| `MONGODB_URI_TEST` | for tests | `mongodb://127.0.0.1:27017/bakery-mern-test` | Separate database for the automated tests. It is **wiped on every test**, so never point it at real data. |

#### Cloudinary (product and category images)

| Variable | Required | What it does |
|---|---|---|
| `CLOUDINARY_CLOUD_NAME` | for uploads | Your Cloudinary cloud name. |
| `CLOUDINARY_API_KEY` | for uploads | API key. |
| `CLOUDINARY_API_SECRET` | for uploads | API secret. **Secret.** |

Without these the app still runs and seeded products show their sample images, but admin image uploads fail. Product images go to the `bakery-products` folder in your Cloudinary account.

#### Email (Mailtrap)

| Variable | Required | Example | What it does |
|---|---|---|---|
| `MAILTRAP_HOST` | for email | `sandbox.smtp.mailtrap.io` | SMTP host. |
| `MAILTRAP_PORT` | for email | `587` | SMTP port. Mailtrap also offers `2525`, `25` and `465`; use `587` if your network blocks `2525`. |
| `MAILTRAP_USER` | for email | — | SMTP username from your Mailtrap inbox. |
| `MAILTRAP_PASS` | for email | — | SMTP password. **Secret.** |
| `MAIL_FROM` | no | `"Artisan Bakery <noreply@artisanbakery.test>"` | Sender name and address. Keep the quotes. |
| `MAIL_MIN_GAP_MS` | no | `2500` | Minimum milliseconds between outgoing emails. Mailtrap's free sandbox rejects rapid sends with "550 Too many emails per second", so the app queues emails and retries them. |
| `ORDER_EMAILS_ENABLED` | no | `false` | `true` also sends order confirmation and status emails. While `false`, only verification and password-reset emails go out, which saves Mailtrap quota. |

Emails are sent in the background. If SMTP isn't configured, actions such as placing an order still succeed and the email failure is logged.

#### eSewa ePay v2 (sandbox)

| Variable | Required | Sandbox value | What it does |
|---|---|---|---|
| `ESEWA_ENABLED` | no | `false` | `true` switches eSewa on. While `false` it is hidden everywhere and new eSewa payments are refused. |
| `ESEWA_PRODUCT_CODE` | for eSewa | `EPAYTEST` | Merchant/product code. |
| `ESEWA_SECRET_KEY` | for eSewa | `8gBm/:&EnhH.1/q` | HMAC key used to sign requests and verify eSewa's response. The sandbox value is eSewa's **public** test key; a production key is secret. |
| `ESEWA_GATEWAY_URL` | for eSewa | `https://rc-epay.esewa.com.np/api/epay/main/v2/form` | Where the payment form is posted. |
| `ESEWA_STATUS_CHECK_URL` | for eSewa | `https://rc.esewa.com.np/api/epay/transaction/status/` | Server-side check that a payment really completed. |

#### Khalti KPG-2 (sandbox)

| Variable | Required | Sandbox value | What it does |
|---|---|---|---|
| `KHALTI_SECRET_KEY` | for Khalti | from test-admin.khalti.com | Server-only key, sent to Khalti as `Authorization: Key <secret>` and never exposed to the browser. **Secret.** |
| `KHALTI_BASE_URL` | no | `https://dev.khalti.com/api/v2/` | Sandbox API. Production is `https://khalti.com/api/v2/`. Keep the trailing slash. |

#### Stripe (test mode)

| Variable | Required | Test value | What it does |
|---|---|---|---|
| `STRIPE_SECRET_KEY` | for card payments | `sk_test_…` | Server-only key from your Stripe dashboard. Card payments stay hidden until it is set. **Secret.** |

#### Testing

| Variable | Required | Example | What it does |
|---|---|---|---|
| `RATE_LIMIT_IN_TEST` | no | `false` | Rate limiters are off under `NODE_ENV=test` so the test suites don't trip them. Set to `true` to test the limiters themselves. |

### `client/.env`

Vite exposes only variables that start with `VITE_`, and they end up in the browser bundle. **Never put secrets here.**

| Variable | Required | Example | What it does |
|---|---|---|---|
| `VITE_API_URL` | **yes** | `http://localhost:5000/api` | Base URL of the API, including `/api`. |
| `VITE_ESEWA_GATEWAY_URL` | for eSewa | `https://rc-epay.esewa.com.np/api/epay/main/v2/form` | eSewa form URL; should match the server's `ESEWA_GATEWAY_URL`. |

### Minimal working setup

To run the store locally you only need `CLIENT_URL`, `JWT_SECRET` and `MONGODB_URI`. Add the Cloudinary, Mailtrap and Khalti keys to turn on image uploads, emails and Khalti payments.

---

## Getting the third-party keys

### Cloudinary
1. Sign up at [cloudinary.com](https://cloudinary.com). The free plan is enough.
2. Open **Dashboard** (or **Settings → API Keys**).
3. Copy **Cloud name**, **API Key** and **API Secret** into `server/.env`.

### Mailtrap
1. Sign up at [mailtrap.io](https://mailtrap.io) and open **Email Testing → Inboxes → My Inbox**.
2. Under **SMTP Settings**, pick **Nodemailer** and copy the host, port, username and password into `server/.env`.
3. Every email the app sends lands in that inbox; nothing reaches real recipients.

### Khalti (sandbox)
1. Sign up as a merchant at [test-admin.khalti.com](https://test-admin.khalti.com). The sandbox OTP is `987654`.
2. Copy the **live secret key** from the sandbox dashboard into `KHALTI_SECRET_KEY`. In the sandbox it's still called the "live" key, but it's a test key.
3. Khalti's developer docs also publish a sample sandbox key you can use for a quick try.

### Stripe (test mode)
1. Sign up at [dashboard.stripe.com](https://dashboard.stripe.com/register). You don't need to activate the account or add a bank account.
2. In the sandbox or test mode, open **Developers → API keys** and copy the **Secret key** (`sk_test_…`) into `STRIPE_SECRET_KEY`.

### eSewa (sandbox)
No sign-up needed: the values in `server/.env.example` are eSewa's public sandbox credentials.

---

## Seeded accounts and data

`npm run seed` creates these accounts:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@bakery.com` | `Admin@1234` |
| Customer | `customer@bakery.com` | `Customer@1234` |
| Customer | `sita@bakery.com` | `Customer@1234` |

It also creates:
- 5 categories: Custom Cakes, Pastries, Artisan Breads, Cookies and Seasonal Specials
- 15 products with variants and dietary tags
- 3 demo orders
- 6 reviews
- these promo codes:

| Code | Rule |
|---|---|
| `WELCOME10` | 10% off (max Rs. 500) |
| `SWEET200` | Rs. 200 off orders of Rs. 1,500 or more |
| `EXPIRED50` | Already expired, for testing the error message |

`npm run seed:destroy` wipes the data without inserting it again.

> Change or remove these demo accounts before using the app with real customers.

---

## Payments: Stripe, Khalti and eSewa test modes

All gateways follow the same safety rules:

- The **server** recomputes every price, discount, tax and total from the database. Numbers sent by the browser are never trusted.
- An online order is marked **paid only after the server confirms the payment with the gateway itself**, never from the redirect URL alone. It is marked paid exactly once, even if the confirmation arrives twice.
- An online order claims stock and promo-code usage when its payment is confirmed. A Cash on Delivery order claims them when it's placed.
- An unpaid online order stays open for the **online payment window** (30 minutes by default). In that time the customer can retry, switch to Cash on Delivery, or pay later from *My orders*. After it the order is cancelled automatically. If a payment arrives after cancellation, the order is flagged **Refund Due** for the admin.

### eSewa (ePay v2)

> Switched off by default. Set `ESEWA_ENABLED=true` in `server/.env` and restart to use it.

1. The server creates the order and signs `total_amount,transaction_uuid,product_code` with HMAC-SHA256.
2. The browser posts the signed form to eSewa.
3. eSewa redirects back to `/payment/esewa/success?data=…`.
4. The server verifies the signature, then confirms `COMPLETE` with eSewa's status-check API.

**Test wallet:** use the eSewa ID, password and OTP listed in the [eSewa developer docs](https://developer.esewa.com.np/pages/Epay).

Before redirecting, the app checks whether eSewa's sandbox is reachable. If it isn't, the customer sees a panel with **Retry**, **Switch to Cash on Delivery** and **Pay later** instead of a broken page.

### Stripe (Checkout, test mode)

1. The server creates a Stripe Checkout session for the order total in NPR.
2. The browser is sent to Stripe's card page.
3. Stripe returns the customer to `/payment/stripe/return?session_id=…`.
4. The server asks Stripe for that session. The order is marked paid only if the session is paid, in NPR, for the exact total.

**Test card:** `4242 4242 4242 4242`, any future expiry date, any 3-digit CVC. `4000 0000 0000 0002` is always declined. No real money moves in test mode.

### Khalti (KPG-2)

1. The server calls Khalti's `epayment/initiate/` with the amount in paisa (total × 100) and an itemised breakdown: goods, VAT, delivery.
2. The browser is sent to Khalti's payment page.
3. Khalti returns the customer to `/payment/khalti/return?pidx=…`.
4. The server calls `epayment/lookup/`. Only the status `Completed` **with a matching amount** marks the order paid. A cancelled or expired payment shows options to try again or switch to Cash on Delivery.

**Test wallet:** Khalti ID `9800000000` to `9800000005`, MPIN/password `1111`, OTP `987654`.

---

## Store settings

Admins change these under **Admin → Store Settings**. Changes take effect within about 30 seconds, with no restart. The defaults live in `server/src/config/settingsDefaults.js`.

| Group | Settings |
|---|---|
| Fulfilment | Delivery on/off, pickup on/off, delivery fee (Rs. 150), free-delivery threshold (Rs. 2,000), minimum delivery order (Rs. 500), serviceable cities |
| Tax | VAT rate (13%), whether listed prices already include VAT |
| Payments | Khalti and Cash on Delivery on/off, plus card payments when `STRIPE_SECRET_KEY` is set and eSewa when `ESEWA_ENABLED=true` (at least one must stay on), online payment window (30 min) |
| Scheduling | Delivery and pickup slots, orders per slot (10), booking window (14 days), minimum prep time |
| Storefront | Store name, pickup address, opening hours, contact and social links, announcement bar, seasonal banner |
| Catalogue | Low-stock threshold, maximum inscription length, order statuses in which customers may cancel |

---

## Business rules

These use the default settings:
- **Prices** are whole rupees. VAT is `round((subtotal − discount) × 13%)`.
- **Delivery** costs Rs. 150, or nothing when `subtotal − discount ≥ Rs. 2,000`. It needs at least Rs. 500 after discount. **Pickup** is always free.
- **Slots** are 2-hour windows in Nepal time (Asia/Kathmandu). The earliest slot offered respects the longest preparation time in the cart: 48 h for custom cakes, 24 h for cakes.
- **Order flow:** `Pending → Confirmed → Baking → Out for Delivery / Ready for Pickup → Delivered`, or `Cancelled`. An unpaid online order can't be confirmed.
- **Cart lines:** identical items merge into one line. Identical means the same product, size and customisation, and the same inscription; extra spaces in the inscription are ignored.
- **Deletion:** a category that still has products can't be deleted. A product that appears in past orders is archived instead, so order history stays intact.

The full rules are in [`docs/SPEC.md`](docs/SPEC.md), and every endpoint is documented in [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

---

## Running tests

```bash
cd server && npm test     # Jest + Supertest (needs MongoDB; uses MONGODB_URI_TEST)
cd client && npm test     # Vitest + React Testing Library
cd client && npm run lint # ESLint
```

- The server tests use a separate database (`MONGODB_URI_TEST`), wiped between tests.
- Payment gateways, Cloudinary and email are mocked, so the tests make no network calls.
- The suites cover auth, role checks, pricing, cart, orders, both payment gateways, uploads, settings and injection attempts.

---

## npm scripts

| Folder | Script | What it does |
|---|---|---|
| server | `npm run dev` | Start the API with auto-reload (nodemon) |
| server | `npm start` | Start the API (production) |
| server | `npm run seed` | Wipe the database and load the demo data |
| server | `npm run seed:destroy` | Wipe the demo data |
| server | `npm test` | Run the server tests |
| client | `npm run dev` | Start the Vite dev server |
| client | `npm run build` | Production build into `client/dist` |
| client | `npm run preview` | Serve the production build locally |
| client | `npm run lint` | Lint the client |
| client | `npm test` | Run the client tests |

---

## API overview

All routes are under `/api`. A success response is `{ success, data, message }`; an error is `{ success: false, error: { code, message, details } }`.

| Area | Base path | Access |
|---|---|---|
| Health | `/health` | public |
| Auth | `/auth` (register, verify email, login, logout, me, forgot/reset password) | public / logged in |
| Store settings | `/settings` | public |
| Products & categories | `/products`, `/categories` | public read, admin write |
| Cart & wishlist | `/cart`, `/wishlist` | logged in (`/cart/quote` is public) |
| Promo codes | `/coupons` | logged in |
| Orders | `/orders` | logged in (own orders only) |
| Payments | `/payments/stripe/*`, `/payments/khalti/*`, `/payments/esewa/*` | logged in / gateway callbacks |
| Reviews | `/reviews` | public read, customers write |
| Admin | `/admin/*` (dashboard, orders, customers, coupons, reviews, settings) | admin only |

The full contract, with request and response shapes and error codes, is in [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

---

## Security

- The login token lives only in an **HTTP-only cookie**, never in `localStorage`. Changing your password signs out your other sessions.
- Passwords are hashed with bcrypt.
- Every protected route checks the logged-in user. Admin routes also check the user's role in the database, so users can't make themselves admin.
- All input is validated with zod. Unknown fields are dropped and MongoDB operators are stripped to block injection.
- The whole API is rate-limited, with stricter limits on login, register and password reset.
- `helmet` sets security headers, CORS only allows `CLIENT_URL`, and stack traces are hidden in production.
- Only admins can upload. Each upload is checked for type (JPEG/PNG/WebP), size (max 5 MB) and file signature before it goes to Cloudinary.
- Payment results are trusted only after the server verifies them with the gateway.

---

## Deploying to production

### Free hosting: Render + MongoDB Atlas

`render.yaml` describes the whole deployment. One Render web service builds the client, runs the API and serves both from the same address. The database lives in MongoDB Atlas.

1. **MongoDB Atlas** ([cloud.mongodb.com](https://cloud.mongodb.com)):
   - Create a **Free** cluster, in Singapore if it's offered.
   - Create a database user with a password.
   - Under **Network Access**, allow `0.0.0.0/0`. Render's free plan has no fixed address of its own, so the database password is what protects the data; use a long random one.
   - Copy the **Drivers** connection string and add the database name: `mongodb+srv://<user>:<password>@<cluster>/bakery-mern?retryWrites=true&w=majority`.
2. **Render** ([dashboard.render.com](https://dashboard.render.com)): choose **New → Blueprint**, connect this repository, and fill in the values it asks for (Atlas, Cloudinary, Mailtrap, Khalti).
3. The first start fills the empty database with the demo store. The admin login is `admin@bakery.com`, with the generated `SEED_ADMIN_PASSWORD` shown in the service's **Environment** tab. A database that already has data is never touched.

Every push to `main` redeploys the site.

**Free plan limits:** the service sleeps after 15 minutes without visitors, and the next visit takes about a minute to wake it. SMTP ports 465 and 587 are blocked, so the Blueprint uses Mailtrap's port 2525.

### Before taking real orders

- **Payments:**
  - **eSewa:** use your live merchant code and secret key, and eSewa's production gateway and status-check URLs.
  - **Khalti:** set `KHALTI_BASE_URL=https://khalti.com/api/v2/` and use the live key from admin.khalti.com.
- **Email:** Mailtrap's sandbox catches every email, so customers receive nothing. Point the SMTP settings at a real sending provider.
- **Demo data:** remove the demo customers, orders and reviews.
- **Hosting:** move to a paid plan so the site doesn't sleep.

### Hosting elsewhere

- With `NODE_ENV=production`, the API serves `client/dist` if that folder exists. Build the client with `VITE_API_URL=/api`.
- Set `CLIENT_URL` to the site's https address (on Render it's detected), a new random `JWT_SECRET`, and `TRUST_PROXY` if there's a proxy in front.
- HTTPS is required, because the login cookie is `Secure` in production.
- If you host the client separately, set `VITE_API_URL` to the API's full address and serve `index.html` for unknown paths. Browsers that block third-party cookies will refuse the login cookie unless both share a parent domain.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `MongooseServerSelectionError` / `ECONNREFUSED 127.0.0.1:27017` | MongoDB isn't running. Start it, or point `MONGODB_URI` at Atlas. |
| Logged in but requests return 401, or "CORS" errors in the console | `CLIENT_URL` in `server/.env` must exactly match the address in the browser, including the port, with no trailing slash. `VITE_API_URL` must point at the API. Restart both after a change. |
| eSewa page says "This site can't be reached" | Some networks, often office networks, block eSewa's sandbox hosts. Try another network such as a mobile hotspot. To check, run `curl -m 10 -I https://rc-epay.esewa.com.np/`: any HTTP response means it's reachable. |
| Khalti says the gateway is unavailable | Check `KHALTI_SECRET_KEY` and `KHALTI_BASE_URL` (with its trailing slash), then restart the server. |
| Emails don't arrive in Mailtrap | Check the Mailtrap credentials. If the server log shows `ETIMEDOUT`, your network blocks that port; try `587`. The app retries automatically on `550 Too many emails per second`. |
| Image upload fails | Check the Cloudinary credentials. Only JPEG, PNG and WebP images up to 5 MB are accepted. |
| Vite or rollup fails to start on Windows with "blocked by policy" | Windows Smart App Control can block native binaries. The project already pins Vite 7 and uses the WebAssembly build of rollup to avoid this. Run `npm install` again if `node_modules` was copied from another machine. |
| Port 5000 or 5173 already in use | Change `PORT` in `server/.env` and update `VITE_API_URL` to match. Vite moves to the next free port on its own; if it does, update `CLIENT_URL`. |
