import { Link } from 'react-router-dom';
import { PenLine } from 'lucide-react';
import { formatNPR } from '../../utils/format';
import { lineOptions } from '../../utils/cart';

export default function OrderItems({ items = [], linkProducts = true }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((it) => (
        <li key={it._id} className="flex gap-3.5 py-3.5">
          <img src={it.image} alt="" className="size-16 shrink-0 rounded-xl bg-cream-dark object-cover" loading="lazy" />
          <div className="min-w-0 flex-1">
            {linkProducts && it.slug ? (
              <Link to={`/products/${it.slug}`} className="font-semibold hover:text-terracotta-deep">
                {it.name}
              </Link>
            ) : (
              <p className="font-semibold">{it.name}</p>
            )}
            <p className="text-xs text-muted">{lineOptions(it).join(' · ')}</p>
            {it.inscription && (
              <p className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-terracotta-light px-2 py-1 text-xs text-terracotta-deep">
                <PenLine className="size-3.5" aria-hidden /> <span className="italic">“{it.inscription}”</span>
              </p>
            )}
            <p className="mt-1 text-xs text-muted">
              {it.quantity} × {formatNPR(it.unitPrice)}
            </p>
          </div>
          <p className="text-sm font-semibold tabular-nums">{formatNPR(it.lineTotal)}</p>
        </li>
      ))}
    </ul>
  );
}
