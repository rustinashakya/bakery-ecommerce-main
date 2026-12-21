import env from '../config/env.js';
import { getTransport } from '../config/mailer.js';
import { fireAndForget } from '../utils/helpers.js';
import {
  emailVerificationTemplate,
  orderConfirmationTemplate,
  orderStatusUpdateTemplate,
  passwordResetTemplate,
  welcomeTemplate,
} from './emailTemplates.js';

/**
 * Email service. Every method returns a promise; callers use the *Async helpers below
 * (fire-and-forget) so email failures never fail a request.
 * Tests: jest.spyOn(emailService, 'send').mockResolvedValue({}) — in NODE_ENV=test the
 * transport is nodemailer jsonTransport (no network) anyway.
 */
export const emailService = {
  async send({ to, subject, html, text }) {
    return getTransport().sendMail({ from: env.MAIL_FROM, to, subject, html, text });
  },
  sendWelcome(user) {
    return emailService.send({ to: user.email, ...welcomeTemplate({ name: user.name, shopUrl: `${env.CLIENT_URL}/shop` }) });
  },
  sendEmailVerification(user, rawToken) {
    const verifyUrl = `${env.CLIENT_URL}/verify-email/${rawToken}`;
    return emailService.send({ to: user.email, ...emailVerificationTemplate({ name: user.name, verifyUrl }) });
  },
  sendPasswordReset(user, rawToken) {
    const resetUrl = `${env.CLIENT_URL}/reset-password/${rawToken}`;
    return emailService.send({ to: user.email, ...passwordResetTemplate({ name: user.name, resetUrl }) });
  },
  sendOrderConfirmation(order) {
    const orderUrl = `${env.CLIENT_URL}/account/orders/${order._id}`;
    return emailService.send({ to: order.customer.email, ...orderConfirmationTemplate({ order, orderUrl }) });
  },
  sendOrderStatusUpdate(order, { note, variant } = {}) {
    const orderUrl = `${env.CLIENT_URL}/account/orders/${order._id}`;
    return emailService.send({ to: order.customer.email, ...orderStatusUpdateTemplate({ order, orderUrl, note, variant }) });
  },
};

/**
 * Fire-and-forget wrappers (errors are logged, never thrown — a request never fails on email).
 * Outside tests, sends are serialised MAIL_MIN_GAP_MS apart (default 2500) because Mailtrap's sandbox
 * rejects bursts ("550 Too many emails per second"); rate-limit rejections are retried with backoff.
 * In NODE_ENV=test they run immediately with no retry.
 */
const MIN_GAP_MS = env.isTest ? 0 : env.MAIL_MIN_GAP_MS;
export const RETRY_DELAYS_MS = [2000, 5000, 10000];
let queue = Promise.resolve();
let lastSentAt = 0;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** "sita@bakery.com" → "s***@bakery.com" (never log full addresses). */
export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

/** SMTP rate-limit / temporary rejection (Mailtrap: 550 5.7.0 Too many emails per second; 421). */
export function isRateLimitError(err) {
  const code = Number(err?.responseCode);
  return code === 550 || code === 421 || /too many|rate limit|try again later/i.test(String(err?.response || err?.message || ''));
}

const describe = ({ template, to, orderNumber }) =>
  `template=${template}${orderNumber ? ` order=${orderNumber}` : ''} to=${maskEmail(to)}`;

function enqueue(fn, meta) {
  const label = `email:${meta.template}`;
  if (env.isTest) {
    fireAndForget(Promise.resolve().then(fn), label);
    return;
  }
  queue = queue.then(async () => {
    for (let attempt = 0; ; attempt += 1) {
      const wait = lastSentAt + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        const info = await fn();
        lastSentAt = Date.now();
        console.log(`[${label}] sent ${describe(meta)} messageId=${info?.messageId || 'n/a'}${attempt ? ` (after ${attempt} retr${attempt === 1 ? 'y' : 'ies'})` : ''}`);
        return;
      } catch (err) {
        lastSentAt = Date.now();
        const retryable = isRateLimitError(err) && attempt < RETRY_DELAYS_MS.length;
        if (!retryable) {
          console.error(`[${label}] failed ${describe(meta)} after ${attempt + 1} attempt(s):`, err?.message || err);
          return;
        }
        console.warn(`[${label}] rate-limited ${describe(meta)}; retrying in ${RETRY_DELAYS_MS[attempt] / 1000}s`);
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  });
}

// Order emails do nothing while ORDER_EMAILS_ENABLED is off; account emails always go out.
export const notify = {
  emailVerification: (user, token) =>
    enqueue(() => emailService.sendEmailVerification(user, token), { template: 'emailVerification', to: user.email }),
  // Not sent at the moment: the verification email doubles as the welcome.
  welcome: (user) => enqueue(() => emailService.sendWelcome(user), { template: 'welcome', to: user.email }),
  passwordReset: (user, token) =>
    enqueue(() => emailService.sendPasswordReset(user, token), { template: 'passwordReset', to: user.email }),
  orderConfirmation: (order) =>
    env.ORDER_EMAILS_ENABLED &&
    enqueue(() => emailService.sendOrderConfirmation(order), {
      template: 'orderConfirmation',
      to: order.customer?.email,
      orderNumber: order.orderNumber,
    }),
  orderStatusUpdate: (order, opts) =>
    env.ORDER_EMAILS_ENABLED &&
    enqueue(() => emailService.sendOrderStatusUpdate(order, opts), {
      template: `orderStatusUpdate${opts?.variant ? `:${opts.variant}` : ''}`,
      to: order.customer?.email,
      orderNumber: order.orderNumber,
    }),
};

export default emailService;
