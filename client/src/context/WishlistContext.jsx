import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { wishlistApi } from '../api/services';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const WishlistContext = createContext(null);

export function WishlistProvider({ children }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(() => new Set());

  const ids = useMemo(() => new Set(user?.wishlist || []), [user?.wishlist]);

  const toggle = useCallback(
    async (productId) => {
      if (!user) {
        // US-K8: guests clicking the heart are sent to login.
        toast.info('Sign in to save favourites to your wishlist.');
        navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
        return;
      }
      if (pending.has(productId)) return;
      setPending((p) => new Set(p).add(productId));
      const saved = ids.has(productId);
      try {
        const res = saved ? await wishlistApi.remove(productId) : await wishlistApi.add(productId);
        setUser((u) => (u ? { ...u, wishlist: res.data.wishlist } : u));
        toast.success(res.message || (saved ? 'Removed from wishlist' : 'Saved to wishlist'));
      } catch (err) {
        toast.error(err);
      } finally {
        setPending((p) => {
          const n = new Set(p);
          n.delete(productId);
          return n;
        });
      }
    },
    [user, ids, pending, setUser, toast, navigate, location.pathname, location.search],
  );

  const value = useMemo(
    () => ({ ids, has: (id) => ids.has(id), toggle, isPending: (id) => pending.has(id) }),
    [ids, toggle, pending],
  );
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used within WishlistProvider');
  return ctx;
}
