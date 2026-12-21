import { getGatewayStatus } from '../services/gatewayStatus.service.js';
import * as khaltiPayment from '../services/khaltiPayment.service.js';
import * as paymentService from '../services/payment.service.js';
import * as stripePayment from '../services/stripePayment.service.js';
import { sendSuccess } from '../utils/response.js';
import { serializePaymentOrder } from '../utils/serializers.js';

export async function initiate(req, res) {
  const payment = await paymentService.initiatePayment(req.user, req.body.orderId);
  sendSuccess(res, { data: { payment } });
}

export async function verify(req, res) {
  const { order, alreadyProcessed } = await paymentService.verifyPayment(req.body.data);
  sendSuccess(res, {
    message: alreadyProcessed ? 'Payment already verified' : 'Payment verified',
    data: { alreadyProcessed, order: serializePaymentOrder(order) },
  });
}

export async function failure(req, res) {
  const data = await paymentService.recordFailure(req.user, req.body.orderId);
  sendSuccess(res, { message: 'Payment was not completed', data });
}

// ----- Khalti (v1.3) -----
export async function khaltiInitiate(req, res) {
  const payment = await khaltiPayment.initiateKhaltiPayment(req.user, req.body.orderId);
  sendSuccess(res, { data: { payment } });
}

/** No auth required; returns only the limited payment summary (never items/address). */
export async function khaltiVerify(req, res) {
  const r = await khaltiPayment.verifyKhaltiPayment(req.body);
  if (r.httpStatus === 202) {
    return sendSuccess(res, {
      status: 202,
      message: 'Payment is still processing',
      data: { khaltiStatus: r.khaltiStatus, message: 'Payment is still processing', order: serializePaymentOrder(r.order) },
    });
  }
  return sendSuccess(res, {
    message: r.alreadyProcessed ? 'Payment already verified' : 'Payment verified',
    data: { alreadyProcessed: !!r.alreadyProcessed, khaltiStatus: r.khaltiStatus, order: serializePaymentOrder(r.order) },
  });
}

// ----- Stripe -----
export async function stripeInitiate(req, res) {
  const r = await stripePayment.initiateStripePayment(req.user, req.body.orderId);
  if (r.alreadyPaid) {
    return sendSuccess(res, { message: 'Payment already received', data: { alreadyPaid: true, order: serializePaymentOrder(r.order) } });
  }
  return sendSuccess(res, { data: { payment: r.payment } });
}

/** No auth required; returns only the limited payment summary (never items/address). */
export async function stripeVerify(req, res) {
  const { order, alreadyProcessed } = await stripePayment.verifyStripePayment(req.body);
  sendSuccess(res, {
    message: alreadyProcessed ? 'Payment already verified' : 'Payment verified',
    data: { alreadyProcessed, stripeStatus: 'complete', order: serializePaymentOrder(order) },
  });
}

/** GET /payments/esewa/gateway-status — §12.9. Always 200 (unreachable is data, not an error). */
export async function gatewayStatus(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { data: await getGatewayStatus({ refresh: req.validatedQuery.refresh === true }) });
}

export async function status(req, res) {
  const { esewaStatus, alreadyProcessed, order } = await paymentService.reconcilePayment(req.user, req.validatedParams.orderId);
  sendSuccess(res, { data: { esewaStatus, alreadyProcessed, order: serializePaymentOrder(order) } });
}
