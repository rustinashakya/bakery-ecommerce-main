import { Heart } from 'lucide-react';
import { useWishlist } from '../../context/WishlistContext';

export default function WishlistButton({ productId, productName, className = '', size = 'md' }) {
  const { has, toggle, isPending } = useWishlist();
  const saved = has(productId);
  const dim = size === 'lg' ? 'size-12' : 'size-9';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(productId);
      }}
      disabled={isPending(productId)}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      className={`flex ${dim} items-center justify-center rounded-full border border-white/60 bg-white/90 shadow-sm backdrop-blur transition hover:scale-105 disabled:opacity-60 ${className}`}
    >
      <Heart className={`${size === 'lg' ? 'size-5' : 'size-4'} transition ${saved ? 'fill-terracotta text-terracotta' : 'text-ink-soft'}`} />
    </button>
  );
}
