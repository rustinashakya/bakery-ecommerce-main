/* eslint-disable no-console */
import Stripe from 'stripe';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';
import { peekSettings } from './settings.service.js';

// Stripe Checkout (https://docs.stripe.com/payments/checkout). Amounts are in paisa (NPR has 2 decimals).
const MIN_SESSION_MS = 31 * 60 * 1000; // Stripe requires at least 30 minutes

const gatewayError = (message = "We couldn't reach Stripe right now. Please try again.") =>
  new AppError(502, 'PAYMENT_GATEWAY_UNAVAILABLE', message);

let sdk = null; // { key, client }
function sdkClient() {
  if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set');
  if (sdk?.key !== env.STRIPE_SECRET_KEY) {
    sdk = { key: env.STRIPE_SECRET_KEY, client: new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10000, maxNetworkRetries: 1 }) };
  }
  return sdk.client;
}

// Tests must never hit the network: in NODE_ENV=test the default client fails like an outage
// unless a test injects one (setStripeClient).
const notMocked = async () => {
  throw Object.assign(new Error('Stripe client is not mocked in tests'), { code: 'STRIPE_NOT_MOCKED' });
};
const testClient = { checkout: { sessions: { create: notMocked, retrieve: notMocked } } };

let injected = null;
const getClient = () => injected || (env.isTest ? testClient : sdkClient());

/** `fake` needs checkout.sessions.create / retrieve. */
export const setStripeClient = (fake) => {
  injected = fake || null;
};
export const resetStripeClient = () => setStripeClient(null);

// Type and code only: some Stripe messages quote part of the API key.
const logError = (action, err) => console.error(`[stripe] ${action} failed:`, err?.type || err?.name, err?.code || err?.statusCode || '');

export const stripeService = {
  /** Create a Checkout session → { sessionId, url, expiresAt }. `attemptId` is the idempotency key. */
  async createSession(order, { attemptId }) {
    const orderId = String(order._id);
    const returnUrl = `${env.CLIENT_URL}/payment/stripe/return`;
    const expiresAt = Math.max(order.expiresAt ? new Date(order.expiresAt).getTime() : 0, Date.now() + MIN_SESSION_MS);
    let s;
    try {
      s = await getClient().checkout.sessions.create(
        {
          mode: 'payment',
          allowed_payment_method_types: ['card'], // replaced payment_method_types in this Stripe API version
          adaptive_pricing: { enabled: false }, // always charge in NPR
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'npr',
                unit_amount: order.pricing.total * 100,
                product_data: { name: `${peekSettings().storeName || 'Artisan Bakery'} order ${order.orderNumber}` },
              },
            },
          ],
          customer_email: order.customer?.email || undefined,
          client_reference_id: orderId,
          metadata: { orderId, orderNumber: order.orderNumber },
          expires_at: Math.floor(expiresAt / 1000),
          // Stripe replaces {CHECKOUT_SESSION_ID}; it must not be URL-encoded
          success_url: `${returnUrl}?session_id={CHECKOUT_SESSION_ID}&order=${orderId}`,
          cancel_url: `${returnUrl}?cancelled=1&order=${orderId}`,
        },
        { idempotencyKey: attemptId },
      );
    } catch (err) {
      logError('create session', err);
      throw gatewayError(
        err?.code === 'amount_too_small'
          ? 'This order total is below the minimum for card payments. Please choose another payment method.'
          : undefined,
      );
    }
    if (!s?.id || !s.url) {
      console.error('[stripe] create session returned no URL');
      throw gatewayError();
    }
    return { sessionId: s.id, url: s.url, expiresAt: s.expires_at ? new Date(s.expires_at * 1000) : null };
  },

  /** Current state of a session. Throws 502 when Stripe can't be reached; the error has `notFound` if Stripe doesn't know the id. */
  async getSession(id) {
    let s;
    try {
      s = await getClient().checkout.sessions.retrieve(id);
    } catch (err) {
      logError('get session', err);
      const notFound = err?.code === 'resource_missing';
      throw Object.assign(
        gatewayError(notFound ? 'Stripe could not find this payment' : "We couldn't confirm your payment with Stripe yet. Please retry."),
        { notFound },
      );
    }
    return {
      sessionId: s.id,
      status: s.status,
      paymentStatus: s.payment_status,
      amountTotal: s.amount_total,
      currency: s.currency,
      paymentIntentId: (typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id) || null,
      orderId: s.metadata?.orderId || s.client_reference_id || null,
      url: s.url || null,
      livemode: !!s.livemode,
    };
  },
};

export default stripeService;
