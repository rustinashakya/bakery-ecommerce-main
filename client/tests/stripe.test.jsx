import { beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const auth = { user: null, status: 'ready' };
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));

const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() };
vi.mock('../src/context/ToastContext', () => ({ useToast: () => toast }));

const store = { settings: null, limits: { orderNotesMax: 300, maxAddresses: 5 }, loading: false, error: null, reload: vi.fn() };
vi.mock('../src/context/SettingsContext', () => ({ useSettings: () => store }));

const item = {
  _id: 'line1',
  quantity: 1,
  lineTotal: 900,
  product: { _id: 'p1', name: 'Chocolate Cake', slug: 'chocolate-cake', primaryImage: 'https://example.com/a.jpg' },
  variant: { _id: 'v1', label: '1kg', price: 900 },
};
const cart = {
  cart: {
    items: [item],
    itemCount: 1,
    leadTimeHours: 0,
    coupon: null,
    pricing: { subtotal: 900, discount: 0, taxableAmount: 900, taxRate: 0.13, pricesIncludeTax: false, tax: 117, deliveryFee: 0, total: 1017 },
  },
  items: [item],
  loading: false,
  error: null,
  setFulfillmentType: vi.fn(),
  refresh: vi.fn(() => Promise.resolve()),
};
vi.mock('../src/context/CartContext', () => ({ useCart: () => cart, lineKey: (l) => l._id }));

const authApi = { addresses: vi.fn() };
const ordersApi = { slots: vi.fn(), place: vi.fn(), get: vi.fn() };
const stripeApi = { initiate: vi.fn(), verify: vi.fn() };
vi.mock('../src/api/services', async (importOriginal) => ({ ...(await importOriginal()), authApi, ordersApi, stripeApi }));

const { default: Checkout } = await import('../src/pages/customer/Checkout');
const { default: Footer } = await import('../src/components/layout/Footer');
const { default: StripePay } = await import('../src/pages/customer/StripePay');
const { default: StripeReturn } = await import('../src/pages/customer/StripeReturn');

const ORDER = 'c'.repeat(24);
const SESSION = 'cs_test_a1Zz9';

const settings = (extra = {}) => ({
  storeName: 'Artisan Bakery',
  deliveryEnabled: false,
  pickupEnabled: true,
  deliveryFee: 150,
  freeDeliveryThreshold: 2000,
  minDeliveryOrder: 500,
  taxRate: 0.13,
  pricesIncludeTax: false,
  serviceableCities: ['Kathmandu'],
  pickupAddress: 'Jhamsikhel Road',
  bookingWindowDays: 14,
  minPrepHours: 2,
  onlinePaymentWindowMinutes: 30,
  customerCancellableStatuses: ['Pending'],
  contact: {},
  social: {},
  stripeEnabled: true,
  stripeAvailable: true,
  stripeTestMode: true,
  esewaEnabled: false,
  esewaAvailable: false,
  khaltiEnabled: true,
  codEnabled: true,
  ...extra,
});

/** Same shape as the API client's errors: field(name) reads the first detail that has it. */
const apiError = (status, code, detail = {}, message = 'Server message') => ({
  status, code, message, details: [detail], field: (name) => detail[name],
});

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  auth.user = { _id: 'u1', role: 'customer', name: 'Sita', email: 'sita@example.com', isEmailVerified: true };
  store.settings = settings();
  authApi.addresses.mockResolvedValue({ data: { addresses: [] } });
  ordersApi.get.mockResolvedValue({ data: { order: { _id: ORDER, expiresAt: new Date(Date.now() + 20 * 60000).toISOString() } } });
  ordersApi.slots.mockResolvedValue({
    data: {
      leadTimeHours: 0,
      earliestAvailable: { date: '2030-01-05', timeSlot: '10:00-12:00' },
      dates: [{ date: '2030-01-05', available: true, slots: [{ timeSlot: '10:00-12:00', available: true, remaining: 5 }] }],
    },
  });
});

describe('checkout', () => {
  const open = async () => {
    const view = render(<MemoryRouter><Checkout /></MemoryRouter>);
    await screen.findByText(/10.*12/, { selector: 'button span' });
    return view;
  };
  const methods = () => [...document.querySelectorAll('input[name="payment"]')].map((i) => i.value);
  const selected = () => document.querySelector('input[name="payment"]:checked')?.value;

  test('card comes first, is selected, and shows the test-mode badge and note', async () => {
    const { container } = await open();
    expect(methods()).toEqual(['Stripe', 'Khalti', 'COD']);
    expect(selected()).toBe('Stripe');
    expect(screen.getByText('Pay by card')).toBeTruthy();
    expect(screen.getByText('Test mode')).toBeTruthy();
    expect(container.textContent).toMatch(/No real money is charged/);
  });

  test('no test-mode wording with a live key', async () => {
    store.settings = settings({ stripeTestMode: false });
    const { container } = await open();
    expect(methods()).toContain('Stripe');
    expect(container.textContent).not.toMatch(/test mode|no real money/i);
  });

  test('hidden when off; the next method is selected', async () => {
    store.settings = settings({ stripeEnabled: false, stripeAvailable: false, stripeTestMode: false });
    const { container } = await open();
    expect(methods()).toEqual(['Khalti', 'COD']);
    expect(selected()).toBe('Khalti');
    expect(container.textContent).not.toMatch(/stripe|by card|test mode/i);
  });

  test('an order whose card page could not be opened is kept, with retry', async () => {
    ordersApi.place.mockResolvedValue({
      data: {
        order: { _id: ORDER, paymentMethod: 'Stripe', expiresAt: new Date(Date.now() + 20 * 60000).toISOString() },
        payment: { method: 'Stripe', paymentUrl: null, sessionId: null, error: { code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'down' } },
      },
    });
    await open();
    fireEvent.click(screen.getByRole('button', { name: /by card$/i }));
    expect(await screen.findByText(/your order is saved/i)).toBeTruthy();
    expect(ordersApi.place.mock.calls[0][0]).toMatchObject({ paymentMethod: 'Stripe' });
    stripeApi.initiate.mockRejectedValue(apiError(502, 'PAYMENT_GATEWAY_UNAVAILABLE'));
    fireEvent.click(screen.getByRole('button', { name: /try card payment again/i }));
    await waitFor(() => expect(stripeApi.initiate).toHaveBeenCalledWith(ORDER));
  });

  test('the footer mentions card only when it is on', () => {
    const footer = () => render(<MemoryRouter><Footer /></MemoryRouter>).container.textContent;
    expect(footer()).toMatch(/Pay online with card or Khalti/);
    cleanup();
    store.settings = settings({ stripeEnabled: false });
    expect(footer()).toMatch(/Pay online with Khalti/);
  });
});

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}
const visit = (url) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/payment/stripe/return" element={<StripeReturn />} />
        <Route path="/payment/stripe/pay/:orderId" element={<StripePay />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
const where = async () => (await screen.findByTestId('where')).textContent;

describe('return page', () => {
  const paidUrl = `/payment/stripe/return?session_id=${SESSION}&order=${ORDER}`;

  test('verifies once with the server, then shows the confirmation', async () => {
    stripeApi.verify.mockResolvedValue({ data: { alreadyProcessed: false, order: { _id: ORDER } } });
    visit(paidUrl);
    expect(await where()).toBe(`/order-confirmation/${ORDER}`);
    expect(stripeApi.verify).toHaveBeenCalledTimes(1);
    expect(stripeApi.verify).toHaveBeenCalledWith(SESSION);
  });

  test('the order comes from the server, not from the address bar', async () => {
    stripeApi.verify.mockResolvedValue({ data: { alreadyProcessed: true, order: { _id: 'd'.repeat(24) } } });
    visit(paidUrl);
    expect(await where()).toBe(`/order-confirmation/${'d'.repeat(24)}`);
  });

  test('cancelled: offers another try or cash, without calling the server', () => {
    visit(`/payment/stripe/return?cancelled=1&order=${ORDER}`);
    expect(screen.getByRole('heading', { name: 'Payment cancelled' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /try again/i }).getAttribute('href')).toBe(`/payment/stripe/pay/${ORDER}`);
    expect(screen.getByRole('button', { name: /cash on delivery/i })).toBeTruthy();
    expect(stripeApi.verify).not.toHaveBeenCalled();
  });

  test('cancelled with a tampered order id: no link is built from it', () => {
    const { container } = visit('/payment/stripe/return?cancelled=1&order=../../admin');
    expect(screen.queryByRole('link', { name: /try again/i })).toBeNull();
    expect(container.innerHTML).not.toContain('admin');
  });

  test('cancelled while signed out: asks to sign in first', () => {
    auth.user = null;
    visit(`/payment/stripe/return?cancelled=1&order=${ORDER}`);
    expect(screen.getByRole('link', { name: /sign in/i }).getAttribute('href')).toMatch(/^\/login\?redirect=/);
  });

  test('402: try again only while the order can still be paid', async () => {
    stripeApi.verify.mockRejectedValue(apiError(402, 'PAYMENT_NOT_COMPLETE', { orderId: ORDER, stripeStatus: 'open', canPay: true }));
    visit(paidUrl);
    expect(await screen.findByRole('link', { name: /try again/i })).toBeTruthy();
    cleanup();
    stripeApi.verify.mockRejectedValue(apiError(402, 'PAYMENT_NOT_COMPLETE', { orderId: ORDER, stripeStatus: 'expired', canPay: false }));
    visit(paidUrl);
    expect(await screen.findByRole('heading', { name: 'Payment expired' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /try again/i })).toBeNull();
  });

  test('502: retry asks the server again and can succeed', async () => {
    stripeApi.verify.mockRejectedValueOnce(apiError(502, 'PAYMENT_GATEWAY_UNAVAILABLE'));
    visit(paidUrl);
    const retry = await screen.findByRole('button', { name: /retry/i });
    stripeApi.verify.mockResolvedValue({ data: { alreadyProcessed: false, order: { _id: ORDER } } });
    fireEvent.click(retry);
    expect(await where()).toBe(`/order-confirmation/${ORDER}`);
    expect(stripeApi.verify).toHaveBeenCalledTimes(2);
  });

  test('no session id: an error, no server call', () => {
    visit('/payment/stripe/return');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(stripeApi.verify).not.toHaveBeenCalled();
  });
});

describe('pay again page', () => {
  test('already paid → confirmation', async () => {
    stripeApi.initiate.mockResolvedValue({ data: { alreadyPaid: true, order: { _id: ORDER } } });
    visit(`/payment/stripe/pay/${ORDER}`);
    expect(await where()).toBe(`/order-confirmation/${ORDER}`);
    expect(stripeApi.initiate).toHaveBeenCalledTimes(1);
  });

  test('gateway down → the order is saved and can be retried', async () => {
    stripeApi.initiate.mockRejectedValue(apiError(502, 'PAYMENT_GATEWAY_UNAVAILABLE'));
    visit(`/payment/stripe/pay/${ORDER}`);
    expect(await screen.findByText(/your order is saved/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /try card payment again/i })).toBeTruthy();
  });

  test('cards turned off → offers cash instead', async () => {
    stripeApi.initiate.mockRejectedValue(apiError(400, 'PAYMENT_METHOD_UNAVAILABLE'));
    visit(`/payment/stripe/pay/${ORDER}`);
    expect(await screen.findByRole('button', { name: /cash on delivery/i })).toBeTruthy();
  });
});
