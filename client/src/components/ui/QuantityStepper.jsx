import { Minus, Plus } from 'lucide-react';

export default function QuantityStepper({ value, onChange, min = 1, max = 20, disabled, size = 'md', label = 'Quantity' }) {
  const h = size === 'sm' ? 'h-8' : 'h-11';
  const w = size === 'sm' ? 'w-8' : 'w-10';
  return (
    <div className={`inline-flex items-center rounded-xl border border-line bg-white ${h}`} role="group" aria-label={label}>
      <button type="button" className={`${w} flex h-full items-center justify-center rounded-l-xl text-ink-soft hover:bg-cream disabled:opacity-40`} onClick={() => onChange(value - 1)} disabled={disabled || value <= min} aria-label="Decrease quantity">
        <Minus className="size-4" />
      </button>
      <span className="min-w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button type="button" className={`${w} flex h-full items-center justify-center rounded-r-xl text-ink-soft hover:bg-cream disabled:opacity-40`} onClick={() => onChange(value + 1)} disabled={disabled || value >= max} aria-label="Increase quantity">
        <Plus className="size-4" />
      </button>
    </div>
  );
}
