import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Search, X, SearchX } from 'lucide-react';
import FilterPanel from '../../components/product/FilterPanel';
import ProductGrid from '../../components/product/ProductGrid';
import SlideOverDrawer from '../../components/ui/SlideOverDrawer';
import Pagination from '../../components/ui/Pagination';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Button from '../../components/ui/Button';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { categoriesApi, productsApi } from '../../api/services';
import { PRODUCT_SORTS } from '../../config/business';
import { pluralize } from '../../utils/format';

const LIMIT = 12;
const csv = (v) => (v ? v.split(',').filter(Boolean) : []);

export default function Shop() {
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);

  const filters = useMemo(
    () => ({
      category: csv(params.get('category')),
      dietary: csv(params.get('dietary')),
      minPrice: params.get('minPrice') || '',
      maxPrice: params.get('maxPrice') || '',
      minRating: params.get('minRating') || '',
      search: params.get('search') || '',
      sort: params.get('sort') || 'newest',
      page: Math.max(1, Number(params.get('page')) || 1),
    }),
    [params],
  );

  // Debounced search input mirrored into the URL (US-C2).
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const [lastUrlSearch, setLastUrlSearch] = useState(filters.search);
  if (filters.search !== lastUrlSearch) {
    setLastUrlSearch(filters.search);
    setSearchDraft(filters.search);
  }
  const debouncedSearch = useDebounce(searchDraft.trim(), 300);

  const update = (patch, { resetPage = true } = {}) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          const val = Array.isArray(v) ? v.join(',') : v;
          if (val === '' || val === undefined || val === null || (k === 'sort' && val === 'newest') || (k === 'page' && Number(val) === 1)) next.delete(k);
          else next.set(k, String(val));
        }
        if (resetPage && !('page' in patch)) next.delete('page');
        return next;
      },
      { replace: false },
    );
  };

  useEffect(() => {
    const value = debouncedSearch.length >= 2 ? debouncedSearch.slice(0, 50) : '';
    if (value !== filters.search) update({ search: value });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const query = {
    page: filters.page,
    limit: LIMIT,
    search: filters.search,
    category: filters.category,
    dietary: filters.dietary,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minRating: filters.minRating,
    sort: filters.sort,
  };
  const products = useApi(() => productsApi.list(query), [params.toString()], { refetchOnFocus: true });
  const categories = useApi(() => categoriesApi.list(), []);

  const activeCount =
    filters.category.length + filters.dietary.length + (filters.minPrice || filters.maxPrice ? 1 : 0) + (filters.minRating ? 1 : 0);
  const clearAll = () => setParams(filters.search ? { search: filters.search } : {});
  const pagination = products.meta?.pagination;
  const categoryNames = filters.category
    .map((slug) => categories.data?.find((c) => c.slug === slug)?.name)
    .filter(Boolean);

  const heading = filters.search
    ? `Results for “${filters.search}”`
    : categoryNames.length === 1
      ? categoryNames[0]
      : 'All bakes';

  const panel = (
    <FilterPanel
      categories={categories.data || []}
      filters={filters}
      priceRange={products.meta?.priceRange}
      onChange={(patch) => update(patch)}
      onClear={clearAll}
      activeCount={activeCount}
    />
  );

  return (
    <div className="container-page py-10">
      <header className="mb-8">
        <p className="eyebrow">The bakery counter</p>
        <h1 className="mt-2 text-4xl font-semibold sm:text-5xl">{heading}</h1>
      </header>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="shop-search" className="sr-only">
            Search bakes
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            id="shop-search"
            type="search"
            value={searchDraft}
            maxLength={50}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search by name or flavour…"
            className="input h-11 pl-10"
          />
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)}>
            <SlidersHorizontal className="size-4" /> Filters {activeCount > 0 && `(${activeCount})`}
          </Button>
          <label htmlFor="shop-sort" className="sr-only">
            Sort by
          </label>
          <select id="shop-sort" value={filters.sort} onChange={(e) => update({ sort: e.target.value })} className="input h-11 w-auto min-w-48 pr-8">
            {PRODUCT_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeCount > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {filters.category.map((slug) => (
            <Chip key={slug} onRemove={() => update({ category: filters.category.filter((c) => c !== slug) })}>
              {categories.data?.find((c) => c.slug === slug)?.name || slug}
            </Chip>
          ))}
          {filters.dietary.map((d) => (
            <Chip key={d} onRemove={() => update({ dietary: filters.dietary.filter((x) => x !== d) })}>
              {d}
            </Chip>
          ))}
          {(filters.minPrice || filters.maxPrice) && (
            <Chip onRemove={() => update({ minPrice: '', maxPrice: '' })}>
              Rs. {filters.minPrice || '0'} – {filters.maxPrice || 'any'}
            </Chip>
          )}
          {filters.minRating && <Chip onRemove={() => update({ minRating: '' })}>{filters.minRating}★ & up</Chip>}
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[250px_1fr]">
        <aside className="hidden lg:block" aria-label="Filters">
          <div className="sticky top-28">{panel}</div>
        </aside>

        <section aria-label="Products" aria-live="polite" className="min-w-0">
          {pagination && !products.loading && (
            <p className="mb-4 text-sm text-muted">{pluralize(pagination.total, 'bake')} found</p>
          )}
          {products.error ? (
            <ErrorState error={products.error} onRetry={products.reload} />
          ) : !products.loading && !products.data?.length ? (
            <EmptyState
              icon={SearchX}
              title="No bakes match… yet"
              description={
                filters.search
                  ? `We couldn’t find anything for “${filters.search}”. Try another word, or loosen your filters.`
                  : 'Try removing a filter or two — something delicious is bound to turn up.'
              }
              action={
                <Button variant="secondary" onClick={() => setParams({})}>
                  Reset search & filters
                </Button>
              }
            />
          ) : (
            <ProductGrid products={products.data || []} loading={products.loading} skeletons={6} className="grid-cols-2 xl:grid-cols-3" />
          )}
          <Pagination
            className="mt-10"
            pagination={pagination}
            onChange={(page) => {
              update({ page }, { resetPage: false });
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </section>
      </div>

      <SlideOverDrawer
        open={drawer}
        onClose={() => setDrawer(false)}
        title="Filters"
        side="left"
        width="max-w-sm"
        footer={
          <Button className="w-full" onClick={() => setDrawer(false)}>
            Show {pagination ? pluralize(pagination.total, 'result') : 'results'}
          </Button>
        }
      >
        <div className="p-5">{panel}</div>
      </SlideOverDrawer>
    </div>
  );
}

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-white py-1 pr-1 pl-3 text-xs font-semibold">
      {children}
      <button type="button" onClick={onRemove} className="rounded-full p-1 text-muted hover:bg-cream hover:text-ink" aria-label={`Remove filter ${typeof children === 'string' ? children : ''}`}>
        <X className="size-3.5" />
      </button>
    </span>
  );
}
