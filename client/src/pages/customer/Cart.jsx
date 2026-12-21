import { ShoppingBag, ArrowRight, Clock, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Skeleton from '../../components/ui/Skeleton';
import CartLine from '../../components/cart/CartLine';
import PriceBreakdown from '../../components/cart/PriceBreakdown';
import CouponForm from '../../components/cart/CouponForm';
import { lineKey, useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { pluralize } from '../../utils/format';

export default function Cart() {
  const { cart, items, itemCount, loading, busy, error, updateQuantity, removeItem, clear, refresh } = useCart();
  const { user } = useAuth();
  const toast = useToast();

  if (loading && !items.length) {
    return (
      <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  if (error && !items.length) {
    return (
      <div className="container-page py-10">
        <ErrorState title="We couldn’t load your bag" error={error} onRetry={() => refresh().catch(() => {})} />
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="container-page py-10">
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is empty"
          description="The ovens are warm and the croissants are flaky. Find something you’ll love."
          action={
            <>
              <Button to="/shop">Start shopping</Button>
              {user && (
                <Button to="/account/wishlist" variant="secondary">
                  View wishlist
                </Button>
              )}
            </>
          }
        />
      </div>
    );
  }

  const onQty = (item, q) => updateQuantity(item, q).catch((e) => toast.error(e));
  const onRemove = (item) => removeItem(item).catch((e) => toast.error(e));

  return (
    <div className="container-page py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Your bag</p>
          <h1 className="mt-2 text-4xl font-semibold">Ready for the oven</h1>
          <p className="mt-1 text-sm text-muted">{pluralize(itemCount, 'item')}</p>
        </div>
        <Button variant="danger-ghost" size="sm" onClick={() => clear().catch((e) => toast.error(e))} disabled={busy}>
          <Trash2 className="size-4" /> Clear bag
        </Button>
      </div>

      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Cart items" className={`card divide-y divide-line px-5 sm:px-6 ${busy ? 'opacity-60' : ''}`}>
          {items.map((item) => (
            <CartLine key={lineKey(item)} item={item} disabled={busy} onQuantity={onQty} onRemove={onRemove} />
          ))}
        </section>

        <aside className="card space-y-5 p-6 lg:sticky lg:top-28" aria-label="Order summary">
          <h2 className="text-2xl font-semibold">Summary</h2>
          {cart.leadTimeHours > 2 && (
            <p className="flex items-center gap-2 rounded-xl bg-honey-light px-3 py-2 text-xs text-[#7a4f0f]">
              <Clock className="size-4 shrink-0" aria-hidden />
              Includes made-to-order items — needs {cart.leadTimeHours}h notice.
            </p>
          )}
          <CouponForm />
          <PriceBreakdown pricing={cart.pricing} couponCode={cart.coupon?.code} />
          <p className="text-xs text-muted">Delivery fee shown for local delivery. Choose pickup at checkout for free collection.</p>
          <Button to="/checkout" size="lg" className="w-full">
            {user ? 'Checkout' : 'Sign in to checkout'} <ArrowRight className="size-4" />
          </Button>
          {!user && <p className="text-center text-xs text-muted">Your bag will be saved to your account when you sign in.</p>}
        </aside>
      </div>
    </div>
  );
}
