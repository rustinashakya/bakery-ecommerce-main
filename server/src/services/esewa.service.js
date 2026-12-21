import crypto from 'node:crypto';
import axios from 'axios';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';
import { getCachedGatewayReachable } from './gatewayStatus.service.js';
import { esewaAmounts } from './pricing.service.js';

export const SIGNED_FIELD_NAMES = 'total_amount,transaction_uuid,product_code';
const REQUIRED_RESPONSE_FIELDS = ['transaction_code', 'status', 'total_amount', 'transaction_uuid', 'product_code', 'signed_field_names', 'signature'];
const REQUIRED_SIGNED = ['total_amount', 'transaction_uuid', 'product_code', 'status'];

/** Default status checker — real HTTP call to ESEWA_STATUS_CHECK_URL (axios, 10 s timeout). */
async function httpStatusCheck({ productCode, totalAmount, transactionUuid }) {
  try {
    const { data } = await axios.get(env.ESEWA_STATUS_CHECK_URL, {
      params: { product_code: productCode, total_amount: totalAmount, transaction_uuid: transactionUuid },
      timeout: 10000,
    });
    if (!data || typeof data !== 'object' || typeof data.status !== 'string') {
      throw new Error('Unexpected status-check response');
    }
    return data;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'PAYMENT_GATEWAY_UNAVAILABLE', "We couldn't confirm your payment with eSewa yet. Please retry.");
  }
}

let statusChecker = httpStatusCheck;

/**
 * eSewa ePay v2 service. All methods are called through this object, so tests can
 * `jest.spyOn(esewaService, 'checkEsewaStatus').mockResolvedValue({...})` or use setStatusChecker(fn).
 */
export const esewaService = {
  sign(message, secret = env.ESEWA_SECRET_KEY) {
    return crypto.createHmac('sha256', secret).update(message).digest('base64');
  },

  generateSignature({ total_amount, transaction_uuid, product_code }) {
    return esewaService.sign(`total_amount=${total_amount},transaction_uuid=${transaction_uuid},product_code=${product_code}`);
  },

  /** Form fields + gateway URL for an order (§12.3). */
  buildPaymentPayload(order) {
    // SPEC §17.3 mapping: amount + tax_amount + service(0) + delivery = total_amount (inclusive or exclusive tax)
    const a = esewaAmounts(order.pricing);
    const fields = {
      amount: String(a.amount),
      tax_amount: String(a.taxAmount),
      total_amount: String(a.total),
      transaction_uuid: order.esewa.transactionUuid,
      product_code: env.ESEWA_PRODUCT_CODE,
      product_service_charge: '0',
      product_delivery_charge: String(a.deliveryCharge),
      success_url: `${env.CLIENT_URL}/payment/esewa/success`,
      failure_url: `${env.CLIENT_URL}/payment/esewa/failure?orderId=${order._id}`,
      signed_field_names: SIGNED_FIELD_NAMES,
      signature: '',
    };
    fields.signature = esewaService.generateSignature(fields);
    return {
      method: 'eSewa',
      gatewayUrl: env.ESEWA_GATEWAY_URL,
      fields,
      expiresAt: order.expiresAt,
      gatewayReachable: getCachedGatewayReachable(), // cached probe only (§12.9); never waits
    };
  },

  /** Base64 → JSON with shape check (steps 1–2). */
  decodeResponse(data) {
    let payload;
    try {
      payload = JSON.parse(Buffer.from(String(data), 'base64').toString('utf8'));
    } catch {
      throw new AppError(400, 'PAYMENT_PAYLOAD_INVALID', 'Payment response could not be read');
    }
    if (!payload || typeof payload !== 'object' || REQUIRED_RESPONSE_FIELDS.some((f) => typeof payload[f] !== 'string')) {
      throw new AppError(400, 'PAYMENT_PAYLOAD_INVALID', 'Payment response is missing required fields');
    }
    return payload;
  },

  /** Steps 3–4: HMAC over signed_field_names, constant-time compare, product code. Returns boolean. */
  verifyResponseSignature(payload) {
    if (!env.ESEWA_SECRET_KEY) return false; // an empty key would let anyone sign a response
    const names = String(payload.signed_field_names).split(',').map((s) => s.trim());
    if (!REQUIRED_SIGNED.every((f) => names.includes(f))) return false;
    const message = names.map((f) => `${f}=${payload[f]}`).join(',');
    const expected = Buffer.from(esewaService.sign(message));
    const given = Buffer.from(String(payload.signature));
    if (expected.length !== given.length) return false;
    if (!crypto.timingSafeEqual(expected, given)) return false;
    return payload.product_code === env.ESEWA_PRODUCT_CODE;
  },

  /** Server-side status check (injectable). Resolves to eSewa's JSON; throws 502 on network failure. */
  checkEsewaStatus(args) {
    return statusChecker(args);
  },
};

export const setStatusChecker = (fn) => {
  statusChecker = fn;
};
export const resetStatusChecker = () => {
  statusChecker = httpStatusCheck;
};

export default esewaService;
