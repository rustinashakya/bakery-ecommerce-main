import { useState } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import { DIETARY_TAGS } from '../../config/business';
import { formatNPR } from '../../utils/format';

function Section({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-line py-5 first:pt-0">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <h3 className="font-sans text-sm font-semibold tracking-wide text-ink uppercase">{title}</h3>
        <ChevronDown className={`size-4 text-muted transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}

function Check({ checked, onChange, children }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg py-1 text-sm text-ink-soft hover:text-ink">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-4 rounded border-line accent-terracotta" />
      <span className="flex-1">{children}</span>
    </label>
  );
}

/** Price inputs keep local draft state; the parent remounts this (via `key`) when the URL changes. */
function PriceRange({ priceRange, minPrice, maxPrice, onApply }) {
  const [min, setMin] = useState(minPrice || '');
  const [max, setMax] = useState(maxPrice || '');
  const [error, setError] = useState('');
  const apply = (e) => {
    e.preventDefault();
    const lo = min === '' ? '' : Math.max(0, Math.min(100000, Math.trunc(Number(min))));
    const hi = max === '' ? '' : Math.max(0, Math.min(100000, Math.trunc(Number(max))));
    if (lo !== '' && hi !== '' && lo > hi) {
      setError('Minimum must be less than maximum.');
      return;
    }
    setError('');
    onApply(lo === '' ? '' : String(lo), hi === '' ? '' : String(hi));
  };
  return (
    <form onSubmit={apply} className="space-y-3" noValidate>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Min (Rs.)
          <input type="number" inputMode="numeric" min={0} max={100000} value={min} onChange={(e) => setMin(e.target.value)} placeholder={priceRange ? String(priceRange.min) : '0'} className="input mt-1" />
        </label>
        <label className="text-xs text-muted">
          Max (Rs.)
          <input type="number" inputMode="numeric" min={0} max={100000} value={max} onChange={(e) => setMax(e.target.value)} placeholder={priceRange ? String(priceRange.max) : ''} className="input mt-1" />
        </label>
      </div>
      {priceRange && (
        <p className="text-xs text-muted">
          Our bakes range from {formatNPR(priceRange.min)} to {formatNPR(priceRange.max)}.
        </p>
      )}
      {error && <p className="text-xs font-medium text-danger">{error}</p>}
      <button type="submit" className="w-full rounded-xl border border-line bg-white py-2 text-sm font-semibold hover:border-ink/30">
        Apply price
      </button>
    </form>
  );
}

export default function FilterPanel({ categories = [], filters, onChange, priceRange, onClear, activeCount }) {
  const toggleIn = (key, value) => {
    const set = new Set(filters[key]);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    onChange({ [key]: [...set] });
  };

  return (
    <div>
      {activeCount > 0 && (
        <button type="button" onClick={onClear} className="mb-4 text-sm font-semibold text-terracotta-deep hover:underline">
          Clear all filters ({activeCount})
        </button>
      )}
      <Section title="Category">
        <div className="space-y-1">
          {categories.map((c) => (
            <Check key={c._id} checked={filters.category.includes(c.slug)} onChange={() => toggleIn('category', c.slug)}>
              <span className="flex justify-between">
                {c.name}
                <span className="text-xs text-muted">{c.productCount}</span>
              </span>
            </Check>
          ))}
          {!categories.length && <p className="text-sm text-muted">Loading categories…</p>}
        </div>
      </Section>
      <Section title="Dietary">
        <div className="space-y-1">
          {DIETARY_TAGS.map((t) => (
            <Check key={t} checked={filters.dietary.includes(t)} onChange={() => toggleIn('dietary', t)}>
              {t}
            </Check>
          ))}
        </div>
        {filters.dietary.length > 1 && <p className="mt-2 text-xs text-muted">Showing bakes that are all of these.</p>}
      </Section>
      <Section title="Price">
        <PriceRange
          key={`${filters.minPrice}-${filters.maxPrice}`}
          priceRange={priceRange}
          minPrice={filters.minPrice}
          maxPrice={filters.maxPrice}
          onApply={(minPrice, maxPrice) => onChange({ minPrice, maxPrice })}
        />
      </Section>
      <Section title="Rating">
        <div className="space-y-1" role="radiogroup" aria-label="Minimum rating">
          {[4, 3, 2].map((r) => (
            <label key={r} className="flex cursor-pointer items-center gap-3 py-1 text-sm text-ink-soft hover:text-ink">
              <input type="radio" name="minRating" checked={filters.minRating === String(r)} onChange={() => onChange({ minRating: String(r) })} className="size-4 accent-terracotta" />
              <span className="inline-flex items-center gap-1">
                {r}
                <Star className="size-3.5 fill-honey text-honey" aria-hidden /> &amp; up
              </span>
            </label>
          ))}
          <label className="flex cursor-pointer items-center gap-3 py-1 text-sm text-ink-soft hover:text-ink">
            <input type="radio" name="minRating" checked={!filters.minRating} onChange={() => onChange({ minRating: '' })} className="size-4 accent-terracotta" />
            Any rating
          </label>
        </div>
      </Section>
    </div>
  );
}
