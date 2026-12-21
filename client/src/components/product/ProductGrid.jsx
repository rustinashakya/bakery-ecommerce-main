import ProductCard from './ProductCard';
import { ProductCardSkeleton } from '../ui/Skeleton';

export default function ProductGrid({ products, loading, skeletons = 8, className = 'grid-cols-2 lg:grid-cols-4' }) {
  return (
    <div className={`grid gap-4 sm:gap-6 ${className}`} aria-busy={loading || undefined}>
      {loading ? Array.from({ length: skeletons }).map((_, i) => <ProductCardSkeleton key={i} />) : products.map((p) => <ProductCard key={p._id} product={p} />)}
    </div>
  );
}
