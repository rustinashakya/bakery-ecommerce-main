import { useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import useOverlay from '../../hooks/useOverlay';

export default function SlideOverDrawer({ open, onClose, title, subtitle, children, footer, side = 'right', width = 'max-w-md' }) {
  const panelRef = useOverlay(open, onClose);
  const titleId = useId();
  if (!open) return null;
  const pos = side === 'right' ? 'right-0 animate-slide-in-right' : 'left-0 animate-slide-in-left';
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 animate-fade-in bg-ink/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`absolute top-0 bottom-0 flex w-full ${width} flex-col bg-white shadow-lift ${pos}`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-xl font-semibold">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="-mr-2 rounded-lg p-2 text-muted hover:bg-cream hover:text-ink" aria-label="Close panel">
            <X className="size-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="border-t border-line bg-cream/50 px-5 py-4 sm:px-6">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}
