import { Star } from 'lucide-react';

export default function StarRating({ value = 0, count, size = 'sm', className = '' }) {
  const s = size === 'lg' ? 'size-5' : size === 'xs' ? 'size-3' : 'size-4';
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className="inline-flex" role="img" aria-label={`Rated ${Number(value).toFixed(1)} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => {
          const fill = Math.max(0, Math.min(1, value - (i - 1)));
          return (
            <span key={i} className={`relative ${s}`}>
              <Star className={`absolute inset-0 ${s} text-line`} fill="currentColor" strokeWidth={0} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={`${s} text-honey`} fill="currentColor" strokeWidth={0} />
              </span>
            </span>
          );
        })}
      </span>
      {count !== undefined && <span className="text-xs text-muted">({count})</span>}
    </span>
  );
}

export function StarInput({ value, onChange, name = 'rating' }) {
  return (
    <div role="radiogroup" aria-label="Rating" className="flex gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <label key={i} className="cursor-pointer">
          <input type="radio" name={name} value={i} checked={value === i} onChange={() => onChange(i)} className="peer sr-only" />
          <Star
            className={`size-7 rounded transition peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta ${i <= value ? 'text-honey' : 'text-line hover:text-honey/50'}`}
            fill="currentColor"
            strokeWidth={0}
            aria-hidden
          />
          <span className="sr-only">{i} star{i > 1 ? 's' : ''}</span>
        </label>
      ))}
    </div>
  );
}
