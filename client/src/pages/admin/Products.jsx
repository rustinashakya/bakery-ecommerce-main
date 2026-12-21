import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Trash2, Package, ArchiveRestore, Archive } from 'lucide-react';
import { AdminPageHeader, SearchInput, Table, Td, Th } from '../../components/admin/AdminUI';
import ProductFormDrawer from '../../components/admin/ProductFormDrawer';
import Button from '../../components/ui/Button';
import Toggle from '../../components/ui/Toggle';
import Pagination from '../../components/ui/Pagination';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { TableSkeleton } from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { adminApi, productsApi } from '../../api/services';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatNPR } from '../../utils/format';

function StockCell({ product, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState(String(product.stock));
  const [saving, setSaving] = useState(false);
  const [synced, setSynced] = useState(product.stock);
  if (product.stock !== synced) {
    setSynced(product.stock);
    setValue(String(product.stock));
  }
  const commit = async () => {
    const n = Number(value);
    if (value === '' || !Number.isInteger(n) || n < 0 || n > 9999) {
      toast.error('Stock must be a whole number 0–9999');
      setValue(String(product.stock));
      return;
    }
    if (n === product.stock) return;
    setSaving(true);
    try {
      const res = await productsApi.setStock(product._id, n);
      onSaved({ ...product, ...res.data.product });
      toast.success(`${product.name}: stock set to ${n}`);
    } catch (err) {
      toast.error(err);
      setValue(String(product.stock));
    } finally {
      setSaving(false);
    }
  };
  const low = product.stock === 0 || !!product.isLowStock; // threshold lives in store settings (server)
  return (
    <input
      aria-label={`Stock for ${product.name}`}
      inputMode="numeric"
      value={value}
      disabled={saving}
      onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={`w-20 rounded-lg border px-2 py-1.5 text-center text-sm font-semibold tabular-nums focus:border-terracotta focus:ring-2 focus:ring-terracotta/20 focus:outline-none ${low ? (product.stock === 0 ? 'border-danger/40 bg-danger-light text-danger' : 'border-honey/40 bg-honey-light text-[#7a4f0f]') : 'border-line bg-white'}`}
    />
  );
}

export default function Products() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search.trim(), 300);
  const [page, setPage] = useState(1);
  const status = params.get('status') || 'all';
  const lowStock = params.get('lowStock') === 'true';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'newest';
  const [drawer, setDrawer] = useState(null); // null | 'new' | product
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [restoringId, setRestoringId] = useState(null);
  const archivedView = status === 'archived';

  const categories = useApi(() => adminApi.categories(), []);
  const list = useApi(
    () => adminApi.products({ page, limit: 20, search: debounced.length >= 2 ? debounced : '', status, lowStock: lowStock ? 'true' : '', category, sort }),
    [page, debounced, status, lowStock, category, sort],
  );

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next);
    setPage(1);
  };

  const patchRow = (p) => list.setData((rows) => (rows || []).map((r) => (r._id === p._id ? { ...r, ...p } : r)));

  const toggle = async (p, key, value) => {
    patchRow({ _id: p._id, [key]: value });
    try {
      const res = await productsApi.setToggles(p._id, { [key]: value });
      patchRow(res.data.product);
    } catch (err) {
      patchRow({ _id: p._id, [key]: !value });
      toast.error(err);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await productsApi.remove(deleting._id);
      // v1.2 §5.5: products in past orders are archived (soft delete), others are hard-deleted.
      if (res.data?.archived) {
        toast.success(`${deleting.name} was archived because it appears in past orders. Find it under “Archived”.`, { title: 'Archived' });
      } else {
        toast.success(`${deleting.name} deleted`);
      }
      setDeleting(null);
      list.reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (p) => {
    setRestoringId(p._id);
    try {
      const res = await productsApi.restore(p._id);
      toast.success(res.message || `${p.name} restored (inactive)`);
      list.reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setRestoringId(null);
    }
  };

  const onSaved = (p) => {
    const exists = list.data?.some((r) => r._id === p._id);
    if (exists) patchRow(p);
    else list.reload();
  };

  return (
    <div>
      <AdminPageHeader
        title="Products"
        description="Catalogue, daily stock and visibility."
        actions={
          <Button onClick={() => setDrawer('new')} disabled={!categories.data}>
            <Plus className="size-4" /> Add product
          </Button>
        }
      />

      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search products…"
            className="w-full sm:w-64"
          />
          <select aria-label="Category" className="input h-10 w-auto" value={category} onChange={(e) => setParam('category', e.target.value)}>
            <option value="">All categories</option>
            {(categories.data || []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
          <select aria-label="Status" className="input h-10 w-auto" value={status} onChange={(e) => setParam('status', e.target.value === 'all' ? '' : e.target.value)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
          </select>
          <select aria-label="Sort" className="input h-10 w-auto" value={sort} onChange={(e) => setParam('sort', e.target.value === 'newest' ? '' : e.target.value)}>
            <option value="newest">Newest</option>
            <option value="name">Name</option>
            <option value="stock_asc">Stock (low first)</option>
            <option value="best_selling">Best selling</option>
            <option value="price_asc">Price</option>
          </select>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-terracotta" checked={lowStock} onChange={(e) => setParam('lowStock', e.target.checked ? 'true' : '')} />
            Low stock only
          </label>
        </div>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <TableSkeleton cols={6} />
        ) : !list.data?.length ? (
          <EmptyState
            compact
            icon={archivedView ? Archive : Package}
            title={archivedView ? 'No archived products' : 'No products found'}
            description={archivedView ? 'Products that appear in past orders are archived instead of deleted, and show up here.' : 'Try a different search or filter — or add your first bake.'}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th>Price</Th>
                <Th>Stock</Th>
                <Th>Sold</Th>
                <Th>Active</Th>
                <Th>Featured</Th>
                <Th>Seasonal</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className={list.loading ? 'opacity-60' : ''}>
              {list.data.map((p) => (
                <tr key={p._id} className="hover:bg-cream/40">
                  <Td>
                    <div className="flex items-center gap-3">
                      <img src={p.primaryImage || p.images?.[0]?.url} alt="" className="size-11 shrink-0 rounded-lg bg-cream-dark object-cover" />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{p.name}</p>
                        <p className="text-xs text-muted">
                          {p.category?.name} · {p.variants?.length} size{p.variants?.length === 1 ? '' : 's'}
                          {p.leadTimeHours > 0 ? ` · ${p.leadTimeHours}h notice` : ''}
                        </p>
                        {p.isArchived && <p className="text-xs font-semibold text-danger">Archived {p.archivedAt ? formatDate(p.archivedAt) : ''}</p>}
                      </div>
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">{formatNPR(p.minPrice)}</Td>
                  <Td>
                    <StockCell product={p} onSaved={patchRow} />
                  </Td>
                  <Td className="tabular-nums">{p.soldCount}</Td>
                  <Td>
                    <Toggle srOnlyLabel label={`${p.name} active`} checked={p.isActive} disabled={p.isArchived} onChange={(v) => toggle(p, 'isActive', v)} />
                  </Td>
                  <Td>
                    <Toggle srOnlyLabel label={`${p.name} featured`} checked={p.isFeatured} disabled={p.isArchived} onChange={(v) => toggle(p, 'isFeatured', v)} />
                  </Td>
                  <Td>
                    <Toggle srOnlyLabel label={`${p.name} seasonal`} checked={p.isSeasonal} disabled={p.isArchived} onChange={(v) => toggle(p, 'isSeasonal', v)} />
                  </Td>
                  <Td className="text-right whitespace-nowrap">
                    {p.isArchived ? (
                      <Button size="xs" variant="secondary" loading={restoringId === p._id} onClick={() => restore(p)}>
                        <ArchiveRestore className="size-3.5" /> Restore
                      </Button>
                    ) : null}
                    <Button size="icon-sm" variant="ghost" onClick={() => setDrawer(p)} aria-label={`Edit ${p.name}`}>
                      <Pencil className="size-4" />
                    </Button>
                    {!p.isArchived && (
                      <Button size="icon-sm" variant="danger-ghost" onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`}>
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination className="p-4" pagination={list.meta?.pagination} onChange={setPage} />
      </div>

      {drawer && (
        <ProductFormDrawer
          key={drawer === 'new' ? 'new' : drawer._id}
          open
          onClose={() => setDrawer(null)}
          product={drawer === 'new' ? null : drawer}
          categories={categories.data || []}
          onSaved={onSaved}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title={`Delete ${deleting?.name}?`}
        description={
          <>
            <span className="block">
              <strong>If it appears in any past order</strong>, it is <strong>archived</strong> instead: hidden from the shop, carts and wishlists, but its photos stay so
              order history, invoices and kitchen slips still render. You can restore it later from the “Archived” filter.
            </span>
            <span className="mt-2 block">
              <strong>If it has never been ordered</strong>, it is <strong>permanently deleted</strong> with its photos and reviews.
            </span>
            <span className="mt-2 block text-muted">To hide it temporarily, switch it to inactive instead.</span>
          </>
        }
        confirmLabel="Delete or archive"
      />
    </div>
  );
}
