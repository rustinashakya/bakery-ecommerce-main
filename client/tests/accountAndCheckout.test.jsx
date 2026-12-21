import { beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const auth = { user: null, status: 'ready', refresh: vi.fn() };
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));

const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() };
vi.mock('../src/context/ToastContext', () => ({ useToast: () => toast }));

const store = { settings: null, limits: { orderNotesMax: 300, maxAddresses: 5 }, loading: false, error: null, reload: vi.fn() };
vi.mock('../src/context/SettingsContext', () => ({ useSettings: () => store }));

const item = {
  _id: 'line1',
  productId: 'p1',
  variantId: 'v1',
  quantity: 1,
  unitPrice: 900,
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
  applyCoupon: vi.fn(),
  removeCoupon: vi.fn(),
};
vi.mock('../src/context/CartContext', () => ({ useCart: () => cart, lineKey: (l) => l._id }));

const authApi = { verifyEmail: vi.fn(), resendVerification: vi.fn(), addresses: vi.fn() };
const ordersApi = { slots: vi.fn(), place: vi.fn() };
vi.mock('../src/api/services', async (importOriginal) => ({ ...(await importOriginal()), authApi, ordersApi }));

const { default: Checkout } = await import('../src/pages/customer/Checkout');
const { default: Footer } = await import('../src/components/layout/Footer');
const { default: VerifyEmail } = await import('../src/pages/customer/VerifyEmail');
const { default: VerifyEmailBar } = await import('../src/components/layout/VerifyEmailBar');

const TOKEN = 'a'.repeat(64);
let id = 0;
/** A new id each time, because a dismissed reminder is remembered per account. */
const customer = (extra = {}) => ({ _id: `u${(id += 1)}`, role: 'customer', name: 'Sita', email: 'sita@example.com', isEmailVerified: false, ...extra });
const settings = (extra = {}) => ({
  storeName: 'Artisan Bakery',
  deliveryEnabled: true,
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
  esewaEnabled: true,
  esewaAvailable: true,
  khaltiEnabled: true,
  codEnabled: true,
  ...extra,
});
const ESEWA_OFF = { esewaEnabled: false, esewaAvailable: false };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  auth.user = null;
  auth.status = 'ready';
  auth.refresh.mockImplementation(async () => auth.user);
  store.settings = settings();
  store.loading = false;
  authApi.verifyEmail.mockResolvedValue({ data: { verified: true } });
  authApi.resendVerification.mockResolvedValue({ data: null });
  authApi.addresses.mockResolvedValue({ data: { addresses: [] } });
  ordersApi.slots.mockResolvedValue({
    data: {
      leadTimeHours: 0,
      earliestAvailable: { date: '2030-01-05', timeSlot: '10:00-12:00' },
      dates: [{ date: '2030-01-05', available: true, slots: [{ timeSlot: '10:00-12:00', available: true, remaining: 5 }] }],
    },
  });
});

describe('email reminder bar', () => {
  const bar = () => render(<VerifyEmailBar />);
  const region = () => screen.queryByRole('region', { name: /email confirmation/i });

  test('shows the address to an unverified customer', () => {
    auth.user = customer();
    bar();
    expect(region().textContent).toContain('sita@example.com');
  });

  test.each([
    ['guests', null],
    ['verified customers', { isEmailVerified: true }],
    ['admins', { role: 'admin' }],
  ])('is hidden for %s', (_who, extra) => {
    auth.user = extra && customer(extra);
    bar();
    expect(region()).toBeNull();
  });

  test('resend asks the server for a new link and confirms it', async () => {
    auth.user = customer();
    bar();
    fireEvent.click(screen.getByRole('button', { name: /resend/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(authApi.resendVerification).toHaveBeenCalledTimes(1);
  });

  test('a too-soon resend shows the server message', async () => {
    auth.user = customer();
    authApi.resendVerification.mockRejectedValue({ status: 429, code: 'RATE_LIMITED', message: 'Please wait a minute before requesting another email.' });
    bar();
    fireEvent.click(screen.getByRole('button', { name: /resend/i }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('Please wait a minute before requesting another email.'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  test('can be dismissed, and stays dismissed for that account only', () => {
    auth.user = customer();
    bar();
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(region()).toBeNull();
    cleanup();
    bar();
    expect(region()).toBeNull();
    cleanup();
    auth.user = customer();
    bar();
    expect(region()).not.toBeNull();
  });
});

describe('/verify-email/:token', () => {
  const open = (token) =>
    render(
      <MemoryRouter initialEntries={[`/verify-email/${token}`]}>
        <Routes>
          <Route path="/verify-email/:token" element={<VerifyEmail />} />
        </Routes>
      </MemoryRouter>,
    );
  const confirm = () => fireEvent.click(screen.getByRole('button', { name: /confirm my email/i }));

  test('uses the link only when the button is pressed', async () => {
    open(TOKEN);
    expect(authApi.verifyEmail).not.toHaveBeenCalled();
    confirm();
    expect((await screen.findByRole('status')).textContent).toMatch(/has been confirmed/i);
    expect(authApi.verifyEmail).toHaveBeenCalledTimes(1);
    expect(authApi.verifyEmail).toHaveBeenCalledWith(TOKEN);
  });

  test('an expired link offers a new one to a signed-in customer', async () => {
    auth.user = customer();
    authApi.verifyEmail.mockRejectedValue({ status: 400, code: 'VERIFY_TOKEN_INVALID', message: 'Verification link is invalid or has expired' });
    open(TOKEN);
    confirm();
    expect((await screen.findByRole('alert')).textContent).toMatch(/expired/i);
    fireEvent.click(screen.getByRole('button', { name: /new link/i }));
    await waitFor(() => expect(authApi.resendVerification).toHaveBeenCalledTimes(1));
  });

  test('an incomplete link never reaches the server', () => {
    open('abc');
    expect(screen.getByRole('alert').textContent).toMatch(/incomplete/i);
    expect(screen.queryByRole('button', { name: /confirm my email/i })).toBeNull();
    expect(authApi.verifyEmail).not.toHaveBeenCalled();
  });
});

describe('payment methods', () => {
  const checkout = async () => {
    auth.user = customer({ isEmailVerified: true });
    const view = render(<MemoryRouter><Checkout /></MemoryRouter>);
    await screen.findByText(/10.*12/, { selector: 'button span' });
    return view;
  };
  const methods = () => [...document.querySelectorAll('input[name="payment"]')].map((i) => i.value);
  const selected = () => document.querySelector('input[name="payment"]:checked')?.value;

  test('eSewa is offered when it is on', async () => {
    await checkout();
    expect(methods()).toEqual(['eSewa', 'Khalti', 'COD']);
  });

  test('with eSewa off, checkout does not mention it and picks the first enabled method', async () => {
    store.settings = settings(ESEWA_OFF);
    const { container } = await checkout();
    expect(methods()).toEqual(['Khalti', 'COD']);
    expect(selected()).toBe('Khalti');
    expect(container.textContent).not.toMatch(/esewa/i);
  });

  test('with only cash on, cash is selected', async () => {
    store.settings = settings({ ...ESEWA_OFF, khaltiEnabled: false });
    await checkout();
    expect(selected()).toBe('COD');
  });

  test('eSewa does not flash while settings load', () => {
    store.settings = null;
    store.loading = true;
    auth.user = customer({ isEmailVerified: true });
    const { container } = render(<MemoryRouter><Checkout /><Footer /></MemoryRouter>);
    expect(container.textContent).not.toMatch(/esewa/i);
  });

  test('the footer names only the enabled methods', () => {
    store.settings = settings(ESEWA_OFF);
    const { container } = render(<MemoryRouter><Footer /></MemoryRouter>);
    expect(container.textContent).toMatch(/Pay online with Khalti/);
    expect(container.textContent).not.toMatch(/esewa/i);
  });
});
