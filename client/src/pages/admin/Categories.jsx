import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, FolderTree, ImagePlus } from 'lucide-react';
import { AdminPageHeader } from '../../components/admin/AdminUI';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';
import Field from '../../components/ui/Field';
import Toggle from '../../components/ui/Toggle';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Skeleton from '../../components/ui/Skeleton';
import Spinner from '../../components/ui/Spinner';
import useApi from '../../hooks/useApi';
import { adminApi, categoriesApi } from '../../api/services';
import { fieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { FIELD_LIMITS } from '../../config/business';
import { useSettings } from '../../context/SettingsContext';
import { mbLabel, mimeLabel } from '../../utils/settings';

function CategoryForm({ initial, onSubmit, onCancel }) {
  const [form, setForm] = useState({
    name: initial?.name || '',
    description: initial?.description || '',
    isActive: initial?.isActive ?? true,
    sortOrder: initial?.sortOrder ?? 0,
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2 || form.name.trim().length > 50) errs.name = 'Name must be 2–50 characters';
    if (form.description.length > FIELD_LIMITS.categoryDescription) errs.description = `Up to ${FIELD_LIMITS.categoryDescription} characters`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await onSubmit({ name: form.name.trim(), description: form.description.trim(), isActive: form.isActive, sortOrder: Number(form.sortOrder) || 0 });
    } catch (err) {
      const fe = fieldErrors(err);
      if (err.code === 'CATEGORY_EXISTS') fe.name = 'A category with this name already exists';
      setErrors(Object.keys(fe).length ? fe : { root: err.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Name" error={errors.name} required>
        <input className="input" value={form.name} maxLength={50} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </Field>
      <Field label="Description" error={errors.description}>
        <textarea className="input min-h-20" value={form.description} maxLength={FIELD_LIMITS.categoryDescription} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      <div className="flex flex-wrap items-end gap-6">
        <Field label="Sort order" hint="Lower shows first">
          <input className="input w-28" inputMode="numeric" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value.replace(/[^\d]/g, '') })} />
        </Field>
        <Toggle checked={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} label="Active" />
      </div>
      {errors.root && <p className="text-sm text-danger">{errors.root}</p>}
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          Save
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ImageButton({ category, onUpdated }) {
  const toast = useToast();
  const { limits } = useSettings();
  const allowedMime = limits?.allowedImageMime || [];
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    if (!limits) return toast.error('Upload limits are still loading — please try again in a moment.');
    if (!allowedMime.includes(file.type)) return toast.error(`Only ${mimeLabel(allowedMime)} images are allowed.`);
    if (file.size > limits.maxUploadBytes) return toast.error(`Image must be ${mbLabel(limits.maxUploadBytes)} or smaller.`);
    setBusy(true);
    try {
      const res = await categoriesApi.setImage(category._id, file);
      onUpdated(res.data.category);
      toast.success('Category image updated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <label className="relative block aspect-[4/3] cursor-pointer overflow-hidden rounded-xl bg-cream-dark" title="Replace image">
      {category.image?.url ? <img src={category.image.url} alt="" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-muted"><ImagePlus className="size-8" aria-hidden /></span>}
      <span className="absolute inset-0 flex items-center justify-center bg-ink/0 text-sm font-semibold text-white opacity-0 transition hover:bg-ink/50 hover:opacity-100 focus-within:bg-ink/50 focus-within:opacity-100">
        {busy ? <Spinner className="size-6" /> : 'Replace image'}
      </span>
      <input ref={ref} type="file" accept={allowedMime.join(',') || 'image/*'} className="sr-only" onChange={(e) => upload(e.target.files?.[0])} disabled={busy} aria-label={`Upload image for ${category.name}`} />
    </label>
  );
}

export default function Categories() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(() => adminApi.categories(), []);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [blocked, setBlocked] = useState(null); // 409 CATEGORY_HAS_PRODUCTS details
  const [busy, setBusy] = useState(false);
  const closeDelete = () => {
    setDeleting(null);
    setBlocked(null);
  };

  const replace = (c) => setData((list) => (list || []).map((x) => (x._id === c._id ? { ...x, ...c } : x)));

  const save = async (body) => {
    if (editing === 'new') {
      const res = await categoriesApi.create(body);
      toast.success(res.message || 'Category created');
      reload();
    } else {
      const res = await categoriesApi.update(editing._id, body);
      replace(res.data.category);
      toast.success(res.message || 'Category updated');
    }
    setEditing(null);
  };

  const remove = async () => {
    setBusy(true);
    try {
      await categoriesApi.remove(deleting._id);
      toast.success('Category deleted');
      closeDelete();
      reload();
    } catch (err) {
      if (err.code === 'CATEGORY_HAS_PRODUCTS') {
        // v1.2 §6.6: blocked while any product (archived included) uses it — show the count + a link to reassign.
        const d = err.details?.find((x) => x.field === 'products') || err.details?.[0] || {};
        setBlocked({ count: d.count ?? deleting.productCount ?? 0, archivedCount: d.archivedCount ?? 0, message: err.message });
        reload();
      } else {
        toast.error(err);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <AdminPageHeader title="Categories" description="Organise the shop’s aisles." actions={<Button onClick={() => setEditing('new')}><Plus className="size-4" /> Add category</Button>} />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState icon={FolderTree} title="No categories yet" description="Create your first category to start organising products." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <article key={c._id} className="card overflow-hidden p-3">
              <ImageButton category={c} onUpdated={replace} />
              <div className="p-2 pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-semibold">{c.name}</h2>
                    <p className="text-xs text-muted">
                      /{c.slug} · {c.productCount} product{c.productCount === 1 ? '' : 's'} · order {c.sortOrder}
                    </p>
                  </div>
                  <Badge tone={c.isActive ? 'sage' : 'neutral'}>{c.isActive ? 'Active' : 'Hidden'}</Badge>
                </div>
                {c.description && <p className="mt-2 line-clamp-2 text-sm text-ink-soft">{c.description}</p>}
                <div className="mt-3 flex gap-1">
                  <Button size="xs" variant="ghost" onClick={() => setEditing(c)}>
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button size="xs" variant="danger-ghost" onClick={() => setDeleting(c)}>
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New category' : `Edit ${editing?.name}`}>
        {editing && <CategoryForm key={editing === 'new' ? 'new' : editing._id} initial={editing === 'new' ? null : editing} onSubmit={save} onCancel={() => setEditing(null)} />}
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        onClose={closeDelete}
        onConfirm={remove}
        loading={busy}
        title={`Delete ${deleting?.name}?`}
        description={
          blocked
            ? null
            : deleting?.productCount
              ? `${deleting.productCount} product(s) use this category (archived ones included). Deletion is blocked until they are moved to another category or deleted.`
              : 'This permanently deletes the category and its image.'
        }
        confirmLabel={blocked ? 'Try again' : 'Delete'}
      >
        {blocked && (
          <div role="alert" className="rounded-xl border border-danger/20 bg-danger-light p-3 text-sm text-danger">
            <p className="font-semibold">{blocked.message || 'This category still has products.'}</p>
            <p className="mt-1">
              {blocked.count} product{blocked.count === 1 ? '' : 's'} use{blocked.count === 1 ? 's' : ''} it
              {blocked.archivedCount ? ` (${blocked.archivedCount} archived)` : ''}. Reassign them to another category, then delete again.
            </p>
          </div>
        )}
        {deleting && (blocked || deleting.productCount > 0) && (
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link className="text-terracotta-deep underline-offset-2 hover:underline" to={`/admin/products?category=${deleting._id}`}>
              View products in this category
            </Link>
            {(blocked?.archivedCount > 0 || !blocked) && (
              <Link className="text-terracotta-deep underline-offset-2 hover:underline" to={`/admin/products?category=${deleting._id}&status=archived`}>
                View archived products
              </Link>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
