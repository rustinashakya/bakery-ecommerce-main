// Display names and pay-again options for an order's payment method (labels only; the server decides what is payable).

/** Short name shown on badges, invoices and order pages. */
export const paymentLabel = (method) => (method === 'Stripe' ? 'Card' : method);

/** The same name inside a sentence, e.g. "your card payment". */
export const paymentName = (method) => (method === 'Stripe' ? 'card' : method);

/** "Pay with Khalti" / "Pay by card". */
export const payActionLabel = (method) => (method === 'Stripe' ? 'Pay by card' : `Pay with ${method}`);

/** Joins names as "A, B or C". */
const orList = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names.join(''));

/** Online methods currently switched on, e.g. "card or Khalti" ('' when none). */
export const onlineMethodsLabel = (settings) =>
  orList([settings?.stripeEnabled && 'card', settings?.esewaEnabled && 'eSewa', settings?.khaltiEnabled && 'Khalti'].filter(Boolean));

const PAY_PATH = { Stripe: 'stripe', Khalti: 'khalti', eSewa: 'esewa' };
const ENABLED_KEY = { Stripe: 'stripeEnabled', eSewa: 'esewaEnabled' };

/** What an unpaid order can still do, given the store's current payment settings. */
export function orderPayment(order, settings) {
  const method = order.paymentMethod;
  const key = ENABLED_KEY[method]; // Khalti stays payable; its own page explains when it's unavailable
  const methodOff = !!key && !!settings && !settings[key];
  return {
    online: method in PAY_PATH,
    methodOff,
    offMessage: `${paymentLabel(method)} payments are turned off right now.`,
    payPath: `/payment/${PAY_PATH[method]}/pay/${order._id}`,
    canPayOnline: !!order.canPay && (!key || !!settings?.[key]),
    canSwitchToCod: !!order.canPay && methodOff && !!settings.codEnabled,
  };
}
