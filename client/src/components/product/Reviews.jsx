import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BadgeCheck, MessageSquareText, Pencil, Trash2 } from 'lucide-react';
import StarRating, { StarInput } from '../ui/StarRating';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Pagination from '../ui/Pagination';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import { LoadingBlock } from '../ui/Skeleton';
import ConfirmDialog from '../ui/ConfirmDialog';
import useApi from '../../hooks/useApi';
import { reviewsApi } from '../../api/services';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { fieldErrors } from '../../api/client';
import { formatDate } from '../../utils/format';

function ReviewForm({ productId, initial, onSaved, onCancel }) {
  const toast = useToast();
  const [rating, setRating] = useState(initial?.rating || 0);
  const [title, setTitle] = useState(initial?.title || '');
  const [comment, setComment] = useState(initial?.comment || '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!rating) errs.rating = 'Please choose a star rating.';
    if (title.trim().length > 80) errs.title = 'Keep the title under 80 characters.';
    if (comment.trim().length < 10) errs.comment = 'Tell us a little more (at least 10 characters).';
    if (comment.trim().length > 1000) errs.comment = 'Reviews can be up to 1,000 characters.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const body = { rating, title: title.trim(), comment: comment.trim() };
      const res = initial ? await reviewsApi.update(initial._id, body) : await reviewsApi.create({ productId, ...body });
      toast.success(res.message || 'Thanks for your review!');
      onSaved(res.data.review);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
      <h3 className="text-lg font-semibold">{initial ? 'Edit your review' : 'Write a review'}</h3>
      <div>
        <span className="label">Your rating</span>
        <StarInput value={rating} onChange={setRating} />
        {errors.rating && <p className="mt-1 text-xs font-medium text-danger">{errors.rating}</p>}
      </div>
      <Field label="Title (optional)" error={errors.title}>
        <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Best cake in Kathmandu" />
      </Field>
      <Field label="Your review" error={errors.comment} hint={`${comment.trim().length}/1000`}>
        <textarea className="input min-h-28" value={comment} maxLength={1000} onChange={(e) => setComment(e.target.value)} placeholder="How was the taste, texture, freshness?" />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          {initial ? 'Save changes' : 'Post review'}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export default function Reviews({ product }) {
  const { user } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('newest');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const list = useApi(() => reviewsApi.forProduct(product._id, { page, limit: 5, sort }), [product._id, page, sort]);
  const eligibility = useApi(() => reviewsApi.eligibility(product._id), [product._id, user?._id], { enabled: !!user });

  const summary = list.meta?.summary;
  const elig = user ? eligibility.data : null;
  const own = elig?.review;

  const refreshAll = () => {
    list.reload();
    eligibility.reload();
    setEditing(false);
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await reviewsApi.remove(own._id);
      toast.success('Your review was deleted');
      setConfirmDelete(false);
      refreshAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="reviews-heading" className="grid gap-10 lg:grid-cols-[300px_1fr]">
      <div>
        <h2 id="reviews-heading" className="text-3xl font-semibold">
          Reviews
        </h2>
        {summary && summary.ratingCount > 0 ? (
          <div className="mt-5">
            <p className="flex items-end gap-3">
              <span className="font-display text-5xl font-semibold">{summary.ratingAverage.toFixed(1)}</span>
              <span className="pb-1.5 text-sm text-muted">out of 5</span>
            </p>
            <StarRating value={summary.ratingAverage} size="lg" className="mt-2" />
            <p className="mt-1 text-sm text-muted">Based on {summary.ratingCount} verified reviews</p>
            <ul className="mt-5 space-y-1.5">
              {[5, 4, 3, 2, 1].map((s) => {
                const n = summary.distribution?.[s] || 0;
                const pct = summary.ratingCount ? (n / summary.ratingCount) * 100 : 0;
                return (
                  <li key={s} className="flex items-center gap-2 text-xs">
                    <span className="w-3 text-muted">{s}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-cream-dark">
                      <span className="block h-full rounded-full bg-honey" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="w-6 text-right text-muted tabular-nums">{n}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          !list.loading && <p className="mt-3 text-sm text-muted">No reviews yet.</p>
        )}

        <div className="mt-6 text-sm">
          {!user ? (
            <p className="text-muted">
              <Link to={`/login?redirect=${encodeURIComponent(location.pathname)}`} className="font-semibold text-terracotta-deep hover:underline">
                Sign in
              </Link>{' '}
              to review bakes you’ve enjoyed.
            </p>
          ) : elig?.reason === 'NOT_PURCHASED' ? (
            <p className="rounded-xl bg-cream-dark px-3 py-2.5 text-muted">Reviews open once you’ve received this bake — only verified buyers can review.</p>
          ) : null}
        </div>
      </div>

      <div className="space-y-6">
        {user && elig?.canReview && <ReviewForm productId={product._id} onSaved={refreshAll} />}
        {own && (
          <div className="card border-terracotta/30 p-5">
            {editing ? (
              <ReviewForm productId={product._id} initial={own} onSaved={refreshAll} onCancel={() => setEditing(false)} />
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <p className="eyebrow">Your review</p>
                  <div className="flex gap-1">
                    <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                    <Button size="xs" variant="danger-ghost" onClick={() => setConfirmDelete(true)}>
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                </div>
                <StarRating value={own.rating} className="mt-2" />
                {own.title && <p className="mt-2 font-semibold">{own.title}</p>}
                <p className="mt-1 text-sm text-ink-soft">{own.comment}</p>
                {own.isHidden && <p className="mt-2 text-xs text-danger">This review is hidden by the bakery.</p>}
              </>
            )}
          </div>
        )}

        <div className="flex items-center justify-between">
          <p className="text-sm text-muted">{list.meta?.pagination ? `${list.meta.pagination.total} reviews` : ''}</p>
          <label className="flex items-center gap-2 text-sm text-muted">
            Sort
            <select
              className="input h-9 w-auto py-1"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="newest">Newest</option>
              <option value="rating_desc">Highest rated</option>
              <option value="rating_asc">Lowest rated</option>
            </select>
          </label>
        </div>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading ? (
          <LoadingBlock lines={4} />
        ) : !list.data?.length ? (
          <EmptyState compact icon={MessageSquareText} title="Be the first to review" description="Tried this bake? Your words help other customers choose." />
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((r) => (
              <li key={r._id} className="py-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StarRating value={r.rating} size="sm" />
                  {r.title && <p className="font-semibold">{r.title}</p>}
                </div>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">{r.comment}</p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="font-semibold text-ink">{r.user?.name}</span>
                  {r.isVerifiedPurchase && (
                    <span className="inline-flex items-center gap-1 text-sage">
                      <BadgeCheck className="size-3.5" aria-hidden /> Verified buyer
                    </span>
                  )}
                  <span>· {formatDate(r.createdAt)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
        <Pagination pagination={list.meta?.pagination} onChange={setPage} />
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete your review?"
        description="This permanently removes your review and rating for this bake."
        confirmLabel="Delete review"
      />
    </section>
  );
}
