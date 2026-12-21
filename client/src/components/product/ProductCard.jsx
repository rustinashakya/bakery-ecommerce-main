import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import Badge from '../ui/Badge';
import StarRating from '../ui/StarRating';
import WishlistButton from './WishlistButton';
import DietaryBadges from './DietaryBadges';
import { formatNPR } from '../../utils/format';

export default function ProductCard({ product, unavailable = false }) {
  const p = product;
  const soldOut = !p.inStock || p.stock <= 0;
  const multiPrice = (p.variants?.length || 0) > 1;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-white transition duration-300 hover:-translate-y-1 hover:shadow-lift">
      <Link to={`/products/${p.slug}`} className="relative block aspect-[4/5] overflow-hidden bg-cream-dark" aria-label={p.name}>
        {p.primaryImage ? (
          <img
            src={p.primaryImage}
            alt={p.name}
            loading="lazy"
            className={`size-full object-cover transition duration-700 ease-out group-hover:scale-110 ${soldOut || unavailable ? 'opacity-70 grayscale-[35%]' : ''}`}
          />
        ) : (
          <div className="flex size-full items-center justify-center font-display text-muted">No image</div>
        )}
        <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5">
          {unavailable ? (
            <Badge tone="ink">Unavailable</Badge>
          ) : soldOut ? (
            <Badge tone="ink">Sold out today</Badge>
          ) : p.isLowStock ? (
            <Badge tone="honey">Only {p.stock} left</Badge>
          ) : null}
          {p.isSeasonal && <Badge tone="terracotta">Seasonal</Badge>}
        </div>
      </Link>
      <WishlistButton productId={p._id} productName={p.name} className="absolute top-3 right-3" />
      <div className="flex flex-1 flex-col p-4">
        <p className="text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">{p.category?.name}</p>
        <h3 className="mt-1 font-display text-lg leading-snug font-semibold">
          <Link to={`/products/${p.slug}`} className="hover:text-terracotta-deep">
            {p.name}
          </Link>
        </h3>
        <div className="mt-1.5 flex items-center gap-2">
          {p.ratingCount > 0 ? <StarRating value={p.ratingAverage} count={p.ratingCount} size="xs" /> : <span className="text-xs text-muted">New</span>}
        </div>
        <DietaryBadges tags={p.dietaryTags} size="xs" className="mt-2.5" />
        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          <p className="font-semibold">
            {multiPrice && <span className="mr-1 text-xs font-medium text-muted">from </span>}
            <span className="text-lg text-terracotta-deep tabular-nums">{formatNPR(p.minPrice)}</span>
          </p>
          {p.leadTimeHours > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted" title={p.leadTimeLabel}>
              <Clock className="size-3.5" aria-hidden />
              {p.leadTimeHours}h notice
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
