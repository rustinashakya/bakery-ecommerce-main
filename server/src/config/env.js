import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Values set outside .env. In tests only these count, so a developer's .env can't change test results.
const { ORDER_EMAILS_ENABLED, ESEWA_ENABLED, STRIPE_SECRET_KEY } = process.env;

// Existing process.env values (e.g. NODE_ENV=test set by cross-env/Jest) are never overridden.
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isTest = NODE_ENV === 'test';
const isProduction = NODE_ENV === 'production';

const DEFAULT_TEST_URI = 'mongodb://127.0.0.1:27017/bakery-mern-test';

/** Reverse-proxy hops to trust: 'true' → 1, a number → that many, anything else → 0 (off). */
function proxyHops(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'true') return 1;
  return /^\d+$/.test(v) ? Number(v) : 0;
}

/** On/off switch: off unless set to true (on by default in tests). */
function featureSwitch(shellValue, name) {
  const v = String((isTest ? shellValue : process.env[name]) || '').trim().toLowerCase();
  return v ? ['1', 'true'].includes(v) : isTest;
}

export const env = {
  NODE_ENV,
  isTest,
  isProduction,
  PORT: Number(process.env.PORT) || 5000,
  TRUST_PROXY: proxyHops(process.env.TRUST_PROXY),
  // Render sets RENDER_EXTERNAL_URL itself; there the API also serves the site, so it is the client URL.
  CLIENT_URL: (process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  MONGODB_URI: isTest
    ? process.env.MONGODB_URI_TEST || DEFAULT_TEST_URI
    : process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bakery-mern',
  SEED_IF_EMPTY: ['1', 'true'].includes(String(process.env.SEED_IF_EMPTY || '').trim().toLowerCase()),
  SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD || '',
  JWT_SECRET: process.env.JWT_SECRET || (isTest ? 'test-only-jwt-secret-not-for-production-use' : ''),
  JWT_EXPIRE: process.env.JWT_EXPIRE || '7d',
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',
  MAILTRAP_HOST: process.env.MAILTRAP_HOST || 'sandbox.smtp.mailtrap.io',
  MAILTRAP_PORT: Number(process.env.MAILTRAP_PORT) || 2525,
  MAILTRAP_USER: process.env.MAILTRAP_USER || '',
  MAILTRAP_PASS: process.env.MAILTRAP_PASS || '',
  MAIL_FROM: process.env.MAIL_FROM || 'Artisan Bakery <noreply@artisanbakery.test>',
  // Minimum gap between outgoing emails (Mailtrap sandbox rate limit). Ignored in NODE_ENV=test.
  MAIL_MIN_GAP_MS: Number.isFinite(Number(process.env.MAIL_MIN_GAP_MS)) && process.env.MAIL_MIN_GAP_MS !== ''
    ? Math.max(0, Number(process.env.MAIL_MIN_GAP_MS))
    : 2500,
  // Order confirmation / status emails. Verification and password-reset emails are always sent.
  ORDER_EMAILS_ENABLED: featureSwitch(ORDER_EMAILS_ENABLED, 'ORDER_EMAILS_ENABLED'),
  // false = eSewa is unavailable, whatever the store settings say
  ESEWA_ENABLED: featureSwitch(ESEWA_ENABLED, 'ESEWA_ENABLED'),
  ESEWA_PRODUCT_CODE: process.env.ESEWA_PRODUCT_CODE || 'EPAYTEST',
  ESEWA_SECRET_KEY: process.env.ESEWA_SECRET_KEY || '',
  ESEWA_GATEWAY_URL:
    process.env.ESEWA_GATEWAY_URL || 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
  ESEWA_STATUS_CHECK_URL:
    process.env.ESEWA_STATUS_CHECK_URL ||
    'https://rc.esewa.com.np/api/epay/transaction/status/',
  // Khalti KPG-2 (sandbox by default). Secret key from test-admin.khalti.com; never sent to the client.
  KHALTI_SECRET_KEY: process.env.KHALTI_SECRET_KEY || '',
  KHALTI_BASE_URL: (process.env.KHALTI_BASE_URL || 'https://dev.khalti.com/api/v2/').replace(/\/*$/, '/'),
  // Stripe secret key; never sent to the client. Empty = card payments are unavailable.
  STRIPE_SECRET_KEY: ((isTest ? STRIPE_SECRET_KEY : process.env.STRIPE_SECRET_KEY) || '').trim(),
};

/** Fail fast on missing critical configuration (not in test). */
export function assertEnv() {
  const required = ['JWT_SECRET', 'MONGODB_URI', ...(env.ESEWA_ENABLED ? ['ESEWA_SECRET_KEY'] : [])];
  const missing = required.filter((k) => !env[k]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

export default env;
