// Remembers which order a Khalti pidx belongs to, so /payment/khalti/return can offer "Try again" /
// "Switch to COD" after a cancelled payment (the verify 402 carries no order id). Session-scoped, ids only.
const KEY = 'bakery_khalti_attempt';

export function rememberKhaltiAttempt(pidx, orderId) {
  if (!pidx || !orderId) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ pidx, orderId }));
  } catch {
    /* storage disabled — the return page falls back to "View my orders" */
  }
}

/** The order id for `pidx`, if this tab started that payment. */
export function orderIdForPidx(pidx) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return saved && saved.pidx === pidx && /^[a-f\d]{24}$/i.test(saved.orderId) ? saved.orderId : null;
  } catch {
    return null;
  }
}
