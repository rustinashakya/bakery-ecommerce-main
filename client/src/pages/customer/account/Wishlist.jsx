import { Heart } from 'lucide-react';
import ProductCard from '../../../components/product/ProductCard';
import EmptyState from '../../../components/ui/EmptyState';
import ErrorState from '../../../components/ui/ErrorState';
import Button from '../../../components/ui/Button';
import { ProductCardSkeleton } from '../../../components/ui/Skeleton';
import useApi from '../../../hooks/useApi';
import { wishlistApi } from '../../../api/services';
import { useWishlist } from '../../../context/WishlistContext';

export default function Wishlist() {
  const { ids } = useWishlist();
  const { data, loading, error, reload } = useApi(() => wishlistApi.list(), []);
  // Hide items un-hearted on this page without refetching.
  const items = (data?.items || []).filter((p) => ids.has(p._id));

  return (
    <div>
      <h2 className="mb-5 text-2xl font-semibold">Wishlist</h2>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading ? (
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      ) : !items.length ? (
        <EmptyState icon={Heart} title="No favourites saved" description="Tap the heart on any bake to keep it here for later." action={<Button to="/shop">Find something to love</Button>} />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:gap-6 xl:grid-cols-3">
          {items.map((p) => (
            <ProductCard key={p._id} product={p} unavailable={p.isActive === false} />
          ))}
        </div>
      )}
    </div>
  );
}
