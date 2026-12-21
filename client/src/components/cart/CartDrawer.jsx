import { useNavigate } from 'react-router-dom';
import { ShoppingBag, Clock } from 'lucide-react';
import SlideOverDrawer from '../ui/SlideOverDrawer';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import Skeleton from '../ui/Skeleton';
import CartLine from './CartLine';
import PriceBreakdown from './PriceBreakdown';
import { lineKey, useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { useSettings } from '../../context/SettingsContext';
import { pluralize } from '../../utils/format';

export default function CartDrawer() {
  const { cart, items, itemCount, drawerOpen, closeDrawer, loading, busy, error, updateQuantity, removeItem, refresh } = useCart();
  const toast = useToast();
  const { settings } = useSettings();
  const navigate = useNavigate();

  const go = (path) => {
    closeDrawer();
    navigate(path);
  };
  const onQty = (item, q) => updateQuantity(item, q).catch((e) => toast.error(e));
  const onRemove = (item) => removeItem(item).catch((e) => toast.error(e));

  return (
    <SlideOverDrawer
      open={drawerOpen}
      onClose={closeDrawer}
      title="Your bag"
      subtitle={itemCount ? pluralize(itemCount, 'item') : undefined}
      footer={
        items.length > 0 && (
          <div className="space-y-4">
            <PriceBreakdown pricing={cart.pricing} couponCode={cart.coupon?.code} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => go('/cart')}>
                View cart
              </Button>
              <Button onClick={() => go('/checkout')} disabled={busy}>
                Checkout
              </Button>
            </div>
          </div>
        )
      }
    >
      {loading && !items.length ? (
        <div className="space-y-4 p-6">
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="size-20" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <ErrorState className="px-6" title="We couldn’t load your bag" error={error} onRetry={() => refresh().catch(() => {})} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is empty"
          description="Nothing in the oven yet. Explore today’s bakes and add something delicious."
          action={<Button onClick={() => go('/shop')}>Browse the bakery</Button>}
          className="px-6"
        />
      ) : (
        <div className="px-5 sm:px-6">
          {settings && cart.leadTimeHours > settings.minPrepHours && (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-honey-light px-3 py-2 text-xs text-[#7a4f0f]">
              <Clock className="size-4 shrink-0" aria-hidden />
              Your bag needs {cart.leadTimeHours}h notice — earliest slots are shown at checkout.
            </p>
          )}
          <div className={`divide-y divide-line ${busy ? 'opacity-60' : ''}`}>
            {items.map((item) => (
              <CartLine key={lineKey(item)} item={item} compact disabled={busy} onQuantity={onQty} onRemove={onRemove} onNavigate={closeDrawer} />
            ))}
          </div>
        </div>
      )}
    </SlideOverDrawer>
  );
}
