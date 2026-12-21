import { Link } from 'react-router-dom';
import { Trash2, PenLine } from 'lucide-react';
import QuantityStepper from '../ui/QuantityStepper';
import { formatNPR } from '../../utils/format';
import { useSettings } from '../../context/SettingsContext';
import { lineOptions } from '../../utils/cart';

export default function CartLine({ item, onQuantity, onRemove, disabled, compact = false, onNavigate }) {
  const p = item.product || {};
  const { limits } = useSettings();
  const cap = limits?.maxLineQty ?? item.quantity; // until settings load, don't allow increases
  const max = Math.max(1, Math.min(cap, p.stock ?? cap));
  return (
    <div className="flex gap-3.5 py-4">
      <Link to={`/products/${p.slug}`} onClick={onNavigate} className="shrink-0 overflow-hidden rounded-xl bg-cream-dark">
        <img src={p.primaryImage} alt={p.name} className={`${compact ? 'size-20' : 'size-24 sm:size-28'} object-cover`} loading="lazy" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link to={`/products/${p.slug}`} onClick={onNavigate} className="line-clamp-2 font-semibold leading-snug hover:text-terracotta-deep">
              {p.name}
            </Link>
            <p className="mt-0.5 text-xs text-muted">{lineOptions(item).join(' · ')}</p>
          </div>
          <p className="shrink-0 text-sm font-semibold tabular-nums">{formatNPR(item.lineTotal)}</p>
        </div>
        {item.inscription && (
          <p className="mt-1.5 inline-flex max-w-full items-center gap-1.5 self-start rounded-lg bg-terracotta-light px-2 py-1 text-xs text-terracotta-deep">
            <PenLine className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate italic">“{item.inscription}”</span>
          </p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
          <QuantityStepper size="sm" value={item.quantity} max={max} disabled={disabled} onChange={(q) => onQuantity(item, q)} label={`Quantity for ${p.name}`} />
          <span className="hidden text-xs text-muted sm:inline">{formatNPR(item.unitPrice)} each</span>
          <button type="button" onClick={() => onRemove(item)} disabled={disabled} className="rounded-lg p-1.5 text-muted hover:bg-danger-light hover:text-danger disabled:opacity-40" aria-label={`Remove ${p.name}`}>
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
