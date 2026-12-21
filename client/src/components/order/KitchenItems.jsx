import { PenLine, Scale } from 'lucide-react';

/**
 * Baker-facing line list (SPEC §17.8): quantity × name, variant/weight, options, dietary tags as bold badges,
 * allergens and the inscription in large type. Renders only from the order's item snapshots.
 */
export default function KitchenItems({ items = [], large = false }) {
  return (
    <ul className={large ? 'space-y-4' : 'divide-y divide-line'}>
      {items.map((it) => {
        const dietary = it.dietaryTags || [];
        const allergens = it.allergens || [];
        const snapshotKnown = Array.isArray(it.dietaryTags); // pre-v1.2 orders lack the snapshot → "—"
        return (
          <li key={it._id} className={large ? 'break-inside-avoid rounded-xl border-2 border-ink p-4' : 'py-3'}>
            <p className={large ? 'text-2xl font-bold' : 'text-base font-semibold'}>
              <span className="tabular-nums">{it.quantity} ×</span> {it.name}
            </p>
            <p className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 ${large ? 'text-lg' : 'text-sm'}`}>
              {it.variantLabel && (
                <span className="inline-flex items-center gap-1 font-bold">
                  <Scale className={large ? 'size-5' : 'size-4'} aria-hidden /> {it.variantLabel}
                </span>
              )}
              {it.flavor && <span>Flavour: <strong>{it.flavor}</strong></span>}
              {it.sponge && <span>Sponge: <strong>{it.sponge}</strong></span>}
              {it.frosting && <span>Frosting: <strong>{it.frosting}</strong></span>}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {dietary.map((t) => (
                <span key={t} className={`rounded-md border-2 border-sage bg-sage-light font-extrabold tracking-wide text-sage uppercase ${large ? 'px-2.5 py-1 text-base' : 'px-2 py-0.5 text-xs'}`}>
                  {t}
                </span>
              ))}
              {!dietary.length && <span className={`text-muted ${large ? 'text-base' : 'text-xs'}`}>Dietary: {snapshotKnown ? 'none' : '—'}</span>}
              <span className={`text-ink-soft ${large ? 'text-base' : 'text-xs'}`}>
                · Allergens: {allergens.length ? <strong>{allergens.join(', ')}</strong> : snapshotKnown ? 'none listed' : '—'}
              </span>
            </div>
            {it.inscription ? (
              <div className={`mt-3 rounded-xl border-2 border-terracotta bg-terracotta-light ${large ? 'p-4' : 'p-3'}`}>
                <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-terracotta-deep uppercase">
                  <PenLine className="size-3.5" aria-hidden /> Inscription
                </p>
                <p className={`mt-1 font-display font-semibold break-words ${large ? 'text-4xl leading-tight' : 'text-2xl italic'}`}>“{it.inscription}”</p>
              </div>
            ) : (
              <p className={`mt-2 text-muted ${large ? 'text-base' : 'text-xs'}`}>No inscription</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
