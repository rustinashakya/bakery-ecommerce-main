import { ChevronLeft, ChevronRight } from 'lucide-react';

function pages(current, total) {
  const set = new Set([1, total, current, current - 1, current + 1]);
  const list = [...set].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  list.forEach((p, i) => {
    if (i && p - list[i - 1] > 1) out.push('…' + p);
    out.push(p);
  });
  return out;
}

export default function Pagination({ pagination, onChange, className = '' }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  const { page, totalPages, hasPrevPage, hasNextPage } = pagination;
  const btn = 'inline-flex h-10 min-w-10 items-center justify-center rounded-xl px-3 text-sm font-semibold transition';
  return (
    <nav aria-label="Pagination" className={`flex items-center justify-center gap-1.5 ${className}`}>
      <button type="button" className={`${btn} text-ink-soft hover:bg-white disabled:opacity-40`} disabled={!hasPrevPage} onClick={() => onChange(page - 1)} aria-label="Previous page">
        <ChevronLeft className="size-4" />
      </button>
      {pages(page, totalPages).map((p) =>
        typeof p === 'string' ? (
          <span key={p} className="px-1 text-muted" aria-hidden>
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`${btn} ${p === page ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-white'}`}
          >
            {p}
          </button>
        ),
      )}
      <button type="button" className={`${btn} text-ink-soft hover:bg-white disabled:opacity-40`} disabled={!hasNextPage} onClick={() => onChange(page + 1)} aria-label="Next page">
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}
