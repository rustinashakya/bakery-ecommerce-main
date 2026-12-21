import { Search } from 'lucide-react';

export function AdminPageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '', label = 'Search' }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" aria-label={label} className="input h-10 pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={100} />
    </div>
  );
}

export function Table({ children, className = '' }) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full min-w-[720px] text-left text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className = '' }) {
  return <th className={`border-b border-line bg-cream/60 px-4 py-3 text-xs font-semibold tracking-wide text-muted uppercase ${className}`}>{children}</th>;
}

export function Td({ children, className = '' }) {
  return <td className={`border-b border-line px-4 py-3 align-middle ${className}`}>{children}</td>;
}

export function Tabs({ tabs, value, onChange, label = 'Filter' }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${value === t.value ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-white'}`}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={`rounded-full px-1.5 text-[11px] ${value === t.value ? 'bg-cream/20' : 'bg-cream-dark'}`}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
