import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Loader2 } from 'lucide-react';
import useDebounce from '../../hooks/useDebounce';
import { productsApi } from '../../api/services';
import { formatNPR } from '../../utils/format';

/** US-C2: 300 ms debounced live search, `limit=6` suggestions, Enter → /shop?search=… */
export default function SearchBox({ className = '', onNavigate, autoFocus = false }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const debounced = useDebounce(term.trim(), 300);
  const navigate = useNavigate();
  const boxRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (debounced.length < 2) {
      setResults([]);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    productsApi
      .list({ search: debounced.slice(0, 50), limit: 6 }, { signal: controller.signal })
      .then((res) => {
        setFailed(false);
        setResults(res.data || []);
        setActive(-1);
      })
      .catch((err) => {
        if (err?.name === 'CanceledError' || controller.signal.aborted) return;
        setResults([]);
        setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [debounced]);

  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const go = (path) => {
    setOpen(false);
    setTerm('');
    onNavigate?.();
    navigate(path);
  };

  const submit = (e) => {
    e.preventDefault();
    if (active >= 0 && results[active]) return go(`/products/${results[active].slug}`);
    const q = term.trim();
    if (q.length >= 2) go(`/shop?search=${encodeURIComponent(q.slice(0, 50))}`);
  };

  const onKeyDown = (e) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? results.length - 1 : a - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showPanel = open && term.trim().length >= 2;

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <form role="search" onSubmit={submit}>
        <label htmlFor={`${listId}-input`} className="sr-only">
          Search bakes
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          id={`${listId}-input`}
          type="search"
          value={term}
          autoFocus={autoFocus}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          maxLength={50}
          placeholder="Search cakes, croissants, sourdough…"
          className="h-10 w-full rounded-full border border-line bg-white/80 pr-10 pl-10 text-sm placeholder:text-muted/80 focus:border-terracotta focus:bg-white focus:ring-2 focus:ring-terracotta/15 focus:outline-none"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        />
        {loading && <Loader2 className="absolute top-1/2 right-3.5 size-4 -translate-y-1/2 animate-spin text-muted" aria-hidden />}
      </form>
      {showPanel && (
        <div className="absolute top-full right-0 left-0 z-50 mt-2 animate-pop-in overflow-hidden rounded-2xl border border-line bg-white shadow-lift">
          <ul id={listId} role="listbox" aria-label="Search suggestions">
            {results.map((p, i) => (
              <li key={p._id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <Link
                  to={`/products/${p.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    go(`/products/${p.slug}`);
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 ${i === active ? 'bg-cream' : 'hover:bg-cream'}`}
                >
                  <img src={p.primaryImage} alt="" className="size-11 rounded-lg object-cover" loading="lazy" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="block text-xs text-muted">{p.category?.name}</span>
                  </span>
                  <span className="text-sm font-semibold text-terracotta-deep">{formatNPR(p.minPrice)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {failed && !loading && (
            <p role="alert" className="px-4 py-5 text-center text-sm text-danger">Search is unavailable right now. Press Enter to try the full shop.</p>
          )}
          {!failed && !loading && debounced.length >= 2 && results.length === 0 && (
            <p className="px-4 py-5 text-center text-sm text-muted">No bakes match “{debounced}”.</p>
          )}
          {results.length > 0 && (
            <button type="button" onClick={() => go(`/shop?search=${encodeURIComponent(term.trim())}`)} className="w-full border-t border-line px-4 py-3 text-left text-sm font-semibold text-terracotta-deep hover:bg-cream">
              See all results for “{term.trim()}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
