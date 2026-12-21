import { beforeEach, describe, expect, test } from 'vitest';
import { formatNPR, safeRedirect, formatSlot } from '../src/utils/format';
import { addGuestLine, clearGuestCart, GUEST_CART_KEY, guestLineKey, normalizeInscription, readGuestCart, sameLine, setGuestCartLimits, writeGuestCart } from '../src/utils/guestCart';

const P = 'a'.repeat(24);
const V = 'b'.repeat(24);

describe('formatNPR (contract §1.1: integers, en-IN grouping)', () => {
  test.each([
    [1981, 'Rs. 1,981'],
    [0, 'Rs. 0'],
    [100000, 'Rs. 1,00,000'],
    [1234567, 'Rs. 12,34,567'],
    [-200, '-Rs. 200'],
    [210.6, 'Rs. 211'],
    ['1500', 'Rs. 1,500'],
    [undefined, 'Rs. 0'],
    [NaN, 'Rs. 0'],
  ])('%p → %s', (v, out) => {
    expect(formatNPR(v)).toBe(out);
  });
});

describe('safeRedirect', () => {
  test.each([
    ['/account/orders', '/account/orders'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    [null, '/'],
  ])('%p → %s', (v, out) => expect(safeRedirect(v)).toBe(out));
});

test('formatSlot', () => {
  expect(formatSlot('16:00-18:00')).toBe('4:00 – 6:00 PM');
  expect(formatSlot('10:00-12:00')).toBe('10:00 AM – 12:00 PM');
});

describe('guest cart (localStorage bakery_guest_cart v1)', () => {
  // v1.2: the per-line cap comes from GET /api/settings limits.maxLineQty (wired by SettingsContext)
  beforeEach(() => {
    localStorage.clear();
    setGuestCartLimits({ maxLineQty: 20 });
  });

  test('round-trips and uses the contract key/version', () => {
    writeGuestCart([{ productId: P, variantId: V, quantity: 2 }]);
    expect(JSON.parse(localStorage.getItem(GUEST_CART_KEY))).toEqual({ version: 1, items: [{ productId: P, variantId: V, quantity: 2 }] });
    expect(readGuestCart()).toEqual([{ productId: P, variantId: V, quantity: 2 }]);
  });

  test('ignores corrupt / wrong-version / invalid items', () => {
    localStorage.setItem(GUEST_CART_KEY, '{not json');
    expect(readGuestCart()).toEqual([]);
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify({ version: 2, items: [{ productId: P, variantId: V, quantity: 1 }] }));
    expect(readGuestCart()).toEqual([]);
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify({ version: 1, items: [
      { productId: 'x', variantId: V, quantity: 1 },
      { productId: P, variantId: V, quantity: -3 },
      { productId: P, variantId: V, quantity: 0 },
      { productId: P, variantId: V, quantity: 99 },
    ] }));
    expect(readGuestCart()).toEqual([{ productId: P, variantId: V, quantity: 20 }]);
  });

  test('addGuestLine sums identical lines (capped at 20) and keeps distinct options separate', () => {
    let items = addGuestLine([], { productId: P, variantId: V, quantity: 15, flavor: 'Vanilla' });
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 10, flavor: 'Vanilla' });
    expect(items).toEqual([{ productId: P, variantId: V, quantity: 20, flavor: 'Vanilla' }]);
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 1, flavor: 'Chocolate' });
    expect(items).toHaveLength(2);
    expect(addGuestLine(items, { productId: P, variantId: V, quantity: 0 })).toHaveLength(2);
  });

  test('sameLine treats missing and empty options as equal; no prices stored', () => {
    expect(sameLine({ productId: P, variantId: V }, { productId: P, variantId: V, flavor: '' })).toBe(true);
    const items = addGuestLine([], { productId: P, variantId: V, quantity: 1, unitPrice: 1 });
    expect(items[0].unitPrice).toBeUndefined();
  });

  test('clearGuestCart / writing empty removes the key', () => {
    writeGuestCart([{ productId: P, variantId: V, quantity: 1 }]);
    clearGuestCart();
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
    writeGuestCart([{ productId: P, variantId: V, quantity: 1 }]);
    writeGuestCart([]);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
  });
});

describe('v1.2 guest cart — limits from settings & line identity (SPEC §17.5)', () => {
  beforeEach(() => {
    localStorage.clear();
    setGuestCartLimits({ maxLineQty: 20 });
  });

  test('cap follows settings: before settings load quantities are not clamped; a new limit applies', () => {
    setGuestCartLimits(null);
    expect(addGuestLine([], { productId: P, variantId: V, quantity: 25 })[0].quantity).toBe(25);
    setGuestCartLimits({ maxLineQty: 5 });
    expect(addGuestLine([], { productId: P, variantId: V, quantity: 25 })[0].quantity).toBe(5);
  });

  test('same cake, different inscriptions → separate lines', () => {
    let items = addGuestLine([], { productId: P, variantId: V, quantity: 1, flavor: 'Chocolate', inscription: 'Happy Birthday Aama' });
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 1, flavor: 'Chocolate', inscription: 'Happy Birthday Ram' });
    expect(items).toHaveLength(2);
  });

  test('whitespace-normalized identical inscription merges; case differences do not', () => {
    let items = addGuestLine([], { productId: P, variantId: V, quantity: 1, inscription: 'Happy  Birthday Aama' });
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 2, inscription: '  Happy Birthday   Aama ' });
    expect(items).toEqual([{ productId: P, variantId: V, quantity: 3, inscription: 'Happy Birthday Aama' }]);
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 1, inscription: 'happy birthday aama' });
    expect(items).toHaveLength(2);
  });

  test('different variant / sponge / frosting → separate lines', () => {
    const V2 = 'c'.repeat(24);
    let items = addGuestLine([], { productId: P, variantId: V, quantity: 1 });
    items = addGuestLine(items, { productId: P, variantId: V2, quantity: 1 });
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 1, sponge: 'Vanilla' });
    items = addGuestLine(items, { productId: P, variantId: V, quantity: 1, frosting: 'Ganache' });
    expect(items).toHaveLength(4);
  });

  test('key format matches the server (product|variant|flavor|sponge|frosting|inscription)', () => {
    expect(guestLineKey({ productId: P, variantId: V, flavor: ' Choc ', inscription: ' Hi   there ' })).toBe(`${P}|${V}|Choc|||Hi there`);
    expect(normalizeInscription('\tA \n B ')).toBe('A B');
  });

  test('stored duplicates (pre-normalization) are deduped on read', () => {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify({ version: 1, items: [
      { productId: P, variantId: V, quantity: 1, inscription: 'Hi  Ram' },
      { productId: P, variantId: V, quantity: 2, inscription: 'Hi Ram' },
    ] }));
    expect(readGuestCart()).toEqual([{ productId: P, variantId: V, quantity: 3, inscription: 'Hi Ram' }]);
  });
});
