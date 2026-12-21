import { useState } from 'react';
import { X } from 'lucide-react';

/** Chip list editor: Enter or comma adds, Backspace on empty removes the last chip. */
export default function TagInput({ id, value = [], onChange, placeholder = 'Type and press Enter', max = 10, maxLength = 40 }) {
  const [draft, setDraft] = useState('');
  const add = (raw) => {
    const v = raw.trim().slice(0, maxLength);
    if (!v || value.some((x) => x.toLowerCase() === v.toLowerCase()) || value.length >= max) return;
    onChange([...value, v]);
  };
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white px-2 py-1.5 focus-within:border-terracotta focus-within:ring-2 focus-within:ring-terracotta/20">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-cream-dark py-0.5 pr-1 pl-2 text-xs font-semibold">
          {t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} className="rounded p-0.5 text-muted hover:text-ink" aria-label={`Remove ${t}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          if (v.endsWith(',')) {
            add(v.slice(0, -1));
            setDraft('');
          } else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
            setDraft('');
          } else if (e.key === 'Backspace' && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (draft.trim()) {
            add(draft);
            setDraft('');
          }
        }}
        placeholder={value.length >= max ? `Max ${max}` : placeholder}
        disabled={value.length >= max}
        className="min-w-32 flex-1 bg-transparent px-1 py-1 text-sm outline-none"
      />
    </div>
  );
}
