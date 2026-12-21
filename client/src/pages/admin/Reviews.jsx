import { useState } from 'react';
import { Eye, EyeOff, Trash2, MessageSquareText, BadgeCheck } from 'lucide-react';
import { AdminPageHeader, SearchInput, Tabs } from '../../components/admin/AdminUI';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import StarRating from '../../components/ui/StarRating';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Skeleton from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { adminApi } from '../../api/services';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../utils/format';

export default function Reviews() {
  const toast = useToast();
  const [visibility, setVisibility] = useState('all');
  const [rating, setRating] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search.trim(), 300);
  const list = useApi(() => adminApi.reviews({ page, limit: 20, visibility, rating, search: debounced }), [page, visibility, rating, debounced]);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(null);

  const toggle = async (r) => {
    setBusy(r._id);
    try {
      const res = await adminApi.setReviewVisibility(r._id, !r.isHidden);
      list.setData((rows) => rows.map((x) => (x._id === r._id ? { ...x, isHidden: res.data.review.isHidden } : x)));
      toast.success(res.message);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('delete');
    try {
      await adminApi.deleteReview(deleting._id);
      toast.success('Review deleted');
      setDeleting(null);
      list.reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <AdminPageHeader title="Reviews" description="Published immediately — hide or remove anything inappropriate." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Visibility"
          value={visibility}
          onChange={(v) => {
            setVisibility(v);
            setPage(1);
          }}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'visible', label: 'Visible' },
            { value: 'hidden', label: 'Hidden' },
          ]}
        />
        <div className="flex gap-2">
          <select aria-label="Rating" className="input h-10 w-auto" value={rating} onChange={(e) => { setRating(e.target.value); setPage(1); }}>
            <option value="">Any rating</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} star{n > 1 ? 's' : ''}
              </option>
            ))}
          </select>
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search text" className="w-56" />
        </div>
      </div>

      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : !list.data?.length ? (
        <EmptyState icon={MessageSquareText} title="No reviews here" description="When customers review their bakes, they’ll show up here." />
      ) : (
        <ul className="space-y-3">
          {list.data.map((r) => (
            <li key={r._id} className={`card flex flex-col gap-4 p-5 sm:flex-row ${r.isHidden ? 'opacity-70' : ''}`}>
              <img src={r.product?.primaryImage} alt="" className="size-16 shrink-0 rounded-xl bg-cream-dark object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StarRating value={r.rating} />
                  {r.title && <p className="font-semibold">{r.title}</p>}
                  {r.isHidden && <Badge tone="neutral">Hidden</Badge>}
                </div>
                <p className="mt-1.5 text-sm text-ink-soft">{r.comment}</p>
                <p className="mt-2 text-xs text-muted">
                  <span className="font-semibold text-ink">{r.user?.name}</span> ({r.user?.email}) on{' '}
                  <a href={`/products/${r.product?.slug}`} className="font-semibold hover:underline" target="_blank" rel="noreferrer">
                    {r.product?.name}
                  </a>{' '}
                  · {formatDate(r.createdAt)}
                  {r.isVerifiedPurchase && (
                    <span className="ml-1 inline-flex items-center gap-0.5 text-sage">
                      <BadgeCheck className="size-3.5" aria-hidden /> verified
                    </span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 gap-1 sm:flex-col">
                <Button size="sm" variant="secondary" onClick={() => toggle(r)} loading={busy === r._id}>
                  {r.isHidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />} {r.isHidden ? 'Unhide' : 'Hide'}
                </Button>
                <Button size="sm" variant="danger-ghost" onClick={() => setDeleting(r)}>
                  <Trash2 className="size-4" /> Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination className="mt-6" pagination={list.meta?.pagination} onChange={setPage} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy === 'delete'} title="Delete this review?" description="The review is removed permanently and the product rating is recalculated." confirmLabel="Delete review" />
    </div>
  );
}
