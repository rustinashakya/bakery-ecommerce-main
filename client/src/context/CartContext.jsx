import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { cartApi } from '../api/services';
import { ApiError } from '../api/client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { addGuestLine, clearGuestCart, readGuestCart, writeGuestCart } from '../utils/guestCart';
import { useSettings } from './SettingsContext';
import { describeSkip } from '../utils/cart';

const CartContext = createContext(null);

const EMPTY_CART = {
  _id: null,
  items: [],
  itemCount: 0,
  coupon: null,
  couponError: null,
  removedItems: [],
  leadTimeHours: 0,
  pricing: {
    fulfillmentType: 'delivery',
    subtotal: 0,
    discount: 0,
    taxableAmount: 0,
    taxRate: null,
    tax: 0,
    deliveryFee: 0,
    freeDeliveryThreshold: null,
    amountToFreeDelivery: 0,
    total: 0,
  },
};


export function CartProvider({ children }) {
  const { user, status } = useAuth();
  const toast = useToast();
  const { limits } = useSettings();
  const maxCartLines = limits?.maxCartLines ?? null;
  const [cart, setCart] = useState(EMPTY_CART);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // last failed load/quote
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fulfillmentType, setFulfillmentType] = useState('delivery');
  const [guestItems, setGuestItems] = useState(() => readGuestCart());
  const quoteSeq = useRef(0);
  const mergePromise = useRef(null);
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const isGuest = !user;

  // ---- server cart -------------------------------------------------------
  const fetchServerCart = useCallback(
    async (type = fulfillmentType) => {
      const res = await cartApi.get(type);
      setCart(res.data.cart);
      setError(null);
      return res.data.cart;
    },
    [fulfillmentType],
  );

  const reportCartNotices = useCallback(
    (c) => {
      if (c?.couponError?.message) toast.warning(c.couponError.message, { title: 'Promo code removed' });
      if (c?.removedItems?.length) {
        c.removedItems.forEach((r) => toast.warning(describeSkip(r), { title: 'Cart updated' }));
      }
    },
    [toast],
  );

  // ---- guest cart (localStorage + public quote) ---------------------------
  const quoteGuest = useCallback(
    async (items, type) => {
      const seq = ++quoteSeq.current;
      if (!items.length) {
        setCart({ ...EMPTY_CART, pricing: { ...EMPTY_CART.pricing, fulfillmentType: type } });
        setError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const res = await cartApi.quote({ items, fulfillmentType: type });
        if (seq !== quoteSeq.current) return;
        const { cart: quoted, skipped = [] } = res.data;
        if (skipped.length) {
          // quoted items[].index refers to the request array. Persist the compacted list and
          // re-quote it so every displayed line's index matches the stored guest cart.
          const drop = new Set(skipped.map((s) => s.index));
          const kept = items.filter((_, i) => !drop.has(i));
          const known = new Map((cartRef.current?.items || []).map((i) => [i.product?._id, i.product?.name]));
          skipped.forEach((sk) => toast.warning(describeSkip({ ...sk, name: sk.name || known.get(sk.productId) }), { title: 'Removed from your cart' }));
          writeGuestCart(kept);
          setGuestItems(kept);
          await quoteGuest(kept, type);
          return;
        }
        setCart(quoted);
        setError(null);
      } catch (err) {
        if (seq === quoteSeq.current) setError(err);
      } finally {
        if (seq === quoteSeq.current) setLoading(false);
      }
    },
    [toast],
  );

  // Load / merge whenever the session changes. US-A2 AC3 + contract §7.8.
  useEffect(() => {
    if (status !== 'ready') return;
    if (!user) {
      quoteGuest(guestItems, fulfillmentType);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const pending = readGuestCart();
        if (pending.length && !mergePromise.current) {
          mergePromise.current = cartApi
            .merge(pending)
            .then((res) => {
              clearGuestCart(); // only after a 200 — never retry a successful merge
              setGuestItems([]);
              const report = res.data.mergeReport || {};
              const issues = (report.skipped?.length || 0) + (report.adjusted?.length || 0);
              if (issues) {
                toast.warning(
                  `${issues} item(s) from your guest cart were adjusted or couldn't be added (availability changed).`,
                  { title: 'Cart merged' },
                );
              } else if (report.mergedCount) {
                toast.success(`${report.mergedCount} item(s) from your guest cart were added to your bag.`);
              }
            })
            .catch((err) => toast.error(err, { title: "We couldn't merge your guest cart" }))
            .finally(() => {
              mergePromise.current = null;
            });
        }
        // StrictMode / fast re-renders: wait for an in-flight merge instead of merging twice.
        if (mergePromise.current) await mergePromise.current;
        const c = await fetchServerCart(fulfillmentType);
        if (!cancelled) reportCartNotices(c);
      } catch (err) {
        if (!cancelled && !(err instanceof ApiError && err.status === 401)) setError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // guestItems intentionally excluded: guest edits re-quote via their own handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id, status, fulfillmentType]);

  const updateGuest = useCallback(
    (items) => {
      writeGuestCart(items);
      setGuestItems(items);
      return quoteGuest(items, fulfillmentType);
    },
    [quoteGuest, fulfillmentType],
  );

  const run = useCallback(async (fn) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }, []);

  /** `line` = CartLineInput (contract §7). `product` is used for the guest soft stock check only. */
  const addItem = useCallback(
    (line, product) =>
      run(async () => {
        if (!isGuest) {
          const res = await cartApi.addItem(line);
          setCart(res.data.cart);
        } else {
          const inCart = guestItems.filter((i) => i.productId === line.productId).reduce((s, i) => s + i.quantity, 0);
          if (product && inCart + line.quantity > product.stock) {
            throw new ApiError({
              status: 409,
              code: 'INSUFFICIENT_STOCK',
              message: product.stock > 0 ? `Only ${product.stock} left today` : 'Sold out today',
            });
          }
          const next = addGuestLine(guestItems, line);
          if (maxCartLines && next.length > maxCartLines) {
            throw new ApiError({ status: 400, code: 'CART_LINE_LIMIT', message: `Your cart can hold up to ${maxCartLines} different items.` });
          }
          await updateGuest(next);
        }
        setDrawerOpen(true);
      }),
    [isGuest, guestItems, run, updateGuest, maxCartLines],
  );

  const updateQuantity = useCallback(
    (item, quantity) =>
      run(async () => {
        if (!isGuest) {
          const res = await cartApi.updateItem(item._id, quantity);
          setCart(res.data.cart);
        } else {
          const next = guestItems.map((g, i) => (i === item.index ? { ...g, quantity } : g));
          await updateGuest(next);
        }
      }),
    [isGuest, guestItems, run, updateGuest],
  );

  const removeItem = useCallback(
    (item) =>
      run(async () => {
        if (!isGuest) {
          const res = await cartApi.removeItem(item._id);
          setCart(res.data.cart);
        } else {
          await updateGuest(guestItems.filter((_, i) => i !== item.index));
        }
      }),
    [isGuest, guestItems, run, updateGuest],
  );

  const clear = useCallback(
    () =>
      run(async () => {
        if (!isGuest) {
          const res = await cartApi.clear();
          setCart(res.data.cart);
        } else {
          await updateGuest([]);
        }
      }),
    [isGuest, run, updateGuest],
  );

  const applyCoupon = useCallback(
    (code) =>
      run(async () => {
        if (isGuest) {
          throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Please sign in to apply a promo code.' });
        }
        const res = await cartApi.applyCoupon(code);
        setCart(res.data.cart);
        return res.message;
      }),
    [isGuest, run],
  );

  const removeCoupon = useCallback(
    () =>
      run(async () => {
        const res = await cartApi.removeCoupon();
        setCart(res.data.cart);
      }),
    [run],
  );

  const refresh = useCallback(async () => {
    if (isGuest) return quoteGuest(guestItems, fulfillmentType);
    const c = await fetchServerCart(fulfillmentType);
    reportCartNotices(c);
    return c;
  }, [isGuest, guestItems, fulfillmentType, quoteGuest, fetchServerCart, reportCartNotices]);

  // Stale-state guard (sweep C): re-price the bag when the tab regains focus (admin may have changed
  // prices, stock or store settings). Throttled to once a minute; skipped while a mutation is running.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  const lastFocusRefresh = useRef(0);
  useEffect(() => {
    if (status !== 'ready') return undefined;
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusRefresh.current < 60 * 1000) return;
      lastFocusRefresh.current = now;
      Promise.resolve(refreshRef.current()).catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [status]);

  const value = useMemo(
    () => ({
      cart,
      items: cart?.items || [],
      itemCount: cart?.itemCount || 0,
      loading,
      busy,
      error,
      isGuest,
      drawerOpen,
      openDrawer: () => setDrawerOpen(true),
      closeDrawer: () => setDrawerOpen(false),
      fulfillmentType,
      setFulfillmentType,
      addItem,
      updateQuantity,
      removeItem,
      clear,
      applyCoupon,
      removeCoupon,
      refresh,
      setServerCart: setCart,
    }),
    [cart, loading, busy, error, isGuest, drawerOpen, fulfillmentType, addItem, updateQuantity, removeItem, clear, applyCoupon, removeCoupon, refresh],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

/** Stable key for a cart line: server `_id`, or the quote `index` for guest lines. */
// eslint-disable-next-line react-refresh/only-export-components
export const lineKey = (item) => item._id || `g-${item.index}`;

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
