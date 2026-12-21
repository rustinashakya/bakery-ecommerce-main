/* eslint-disable no-console */
import axios from 'axios';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';
import { peekSettings } from './settings.service.js';

// Khalti KPG-2 Web Checkout (https://docs.khalti.com/khalti-epayment/). Amounts are in PAISA.
export const KHALTI_STATUSES = ['Completed', 'Pending', 'Initiated', 'Refunded', 'Expired', 'User canceled', 'Partially Refunded'];

const gatewayError = (message = "We couldn't reach Khalti right now. Please try again.") =>
  new AppError(502, 'PAYMENT_GATEWAY_UNAVAILABLE', message);

/**
 * Default HTTP client: axios, 10 s timeout, `Authorization: Key <secret>`.
 * Resolves to { status, data } for every HTTP response (4xx bodies are inspected by the caller);
 * rejects only on transport errors (DNS, refused, timeout).
 */
async function axiosClient(method, path, body) {
  const res = await axios.request({
    method,
    url: new URL(path, env.KHALTI_BASE_URL).toString(),
    data: body,
    timeout: 10000,
    headers: { Authorization: `Key ${env.KHALTI_SECRET_KEY}`, 'Content-Type': 'application/json' },
    validateStatus: () => true,
  });
  return { status: res.status, data: res.data };
}

// Tests must never hit the network: in NODE_ENV=test the default client fails like an outage
// unless a test injects one (setKhaltiClient) or spies on khaltiService.initiate / lookup.
async function testClient() {
  throw Object.assign(new Error('Khalti client is not mocked in tests'), { code: 'KHALTI_NOT_MOCKED' });
}

const defaultClient = () => (env.isTest ? testClient : axiosClient);
let client = defaultClient();

export const setKhaltiClient = (fn) => {
  client = typeof fn === 'function' ? fn : defaultClient();
};
export const resetKhaltiClient = () => setKhaltiClient(null);

const errText = (data) => {
  if (!data || typeof data !== 'object') return '';
  if (data.detail) return String(data.detail);
  return Object.entries(data)
    .filter(([k]) => k !== 'error_key')
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' ') : v}`)
    .join('; ')
    .slice(0, 300);
};

/** Paisa line items; zero lines omitted. Sum always equals total × 100. */
export function buildAmountBreakdown(pricing) {
  const taxable = pricing.taxableAmount ?? pricing.subtotal - (pricing.discount || 0);
  const goods = pricing.pricesIncludeTax ? taxable - pricing.tax : taxable;
  return [
    { label: 'Goods (after discount)', amount: goods * 100 },
    { label: `VAT ${+((pricing.taxRate ?? 0) * 100).toFixed(2)}%`, amount: pricing.tax * 100 },
    { label: 'Delivery', amount: pricing.deliveryFee * 100 },
  ].filter((l) => l.amount > 0);
}

/** Khalti expects a local 10-digit mobile number. */
const khaltiPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const local = digits.startsWith('977') && digits.length === 13 ? digits.slice(3) : digits;
  return /^9[78]\d{8}$/.test(local) ? local : undefined;
};

export const khaltiService = {
  /** Build the initiate request body for an order attempt (pure). */
  buildInitiateBody(order, { purchaseOrderId }) {
    const name = order.customer?.name || 'Customer';
    const phone = khaltiPhone(order.customer?.phone);
    return {
      return_url: `${env.CLIENT_URL}/payment/khalti/return`,
      website_url: `${env.CLIENT_URL}/`,
      amount: order.pricing.total * 100,
      purchase_order_id: purchaseOrderId,
      purchase_order_name: `${peekSettings().storeName || 'Artisan Bakery'} order ${order.orderNumber}`.slice(0, 100),
      customer_info: { name, email: order.customer?.email || undefined, ...(phone ? { phone } : {}) },
      amount_breakdown: buildAmountBreakdown(order.pricing),
      merchant_order_id: String(order._id),
    };
  },

  /**
   * POST /epayment/initiate/ → { pidx, paymentUrl, expiresAt, expiresIn }.
   * Throws 502 PAYMENT_GATEWAY_UNAVAILABLE on transport errors, 401 or validation errors.
   */
  async initiate(body) {
    let res;
    try {
      res = await client('POST', 'epayment/initiate/', body);
    } catch (err) {
      console.error('[khalti] initiate transport error:', err?.code || err?.message);
      throw gatewayError();
    }
    const d = res?.data || {};
    if (res.status >= 200 && res.status < 300 && d.pidx && d.payment_url) {
      return {
        pidx: d.pidx,
        paymentUrl: d.payment_url,
        expiresAt: d.expires_at ? new Date(d.expires_at) : null,
        expiresIn: d.expires_in ?? null,
      };
    }
    if (res.status === 401) console.error('[khalti] initiate rejected: invalid KHALTI_SECRET_KEY');
    else console.error(`[khalti] initiate failed (HTTP ${res.status}): ${errText(d)}`);
    throw gatewayError(
      res.status === 400 ? `Khalti rejected the payment request (${errText(d) || 'validation error'})` : undefined,
    );
  },

  /**
   * POST /epayment/lookup/ → { pidx, status, totalAmount (paisa), transactionId, fee, refunded }.
   * "Expired" / "User canceled" can come back as HTTP 400 with the same body — returned as a status.
   */
  async lookup(pidx) {
    let res;
    try {
      res = await client('POST', 'epayment/lookup/', { pidx });
    } catch (err) {
      console.error('[khalti] lookup transport error:', err?.code || err?.message);
      throw gatewayError("We couldn't confirm your payment with Khalti yet. Please retry.");
    }
    const d = res?.data || {};
    if (typeof d.status === 'string' && KHALTI_STATUSES.includes(d.status)) {
      return {
        pidx: d.pidx || pidx,
        status: d.status,
        totalAmount: Number(d.total_amount),
        transactionId: d.transaction_id || null,
        fee: d.fee ?? null,
        refunded: !!d.refunded,
      };
    }
    console.error(`[khalti] lookup failed (HTTP ${res.status}): ${errText(d)}`);
    throw gatewayError(
      res.status === 404 || /not found/i.test(errText(d))
        ? 'Khalti could not find this payment'
        : "We couldn't confirm your payment with Khalti yet. Please retry.",
    );
  },
};

export default khaltiService;
