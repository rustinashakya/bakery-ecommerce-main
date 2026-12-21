import { useState } from 'react';
import { Plus, Pencil, Trash2, TicketPercent } from 'lucide-react';
import { AdminPageHeader, SearchInput, Table, Tabs, Td, Th } from '../../components/admin/AdminUI';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';
import Field from '../../components/ui/Field';
import Toggle from '../../components/ui/Toggle';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { TableSkeleton } from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { couponsApi } from '../../api/services';
import { fieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatNPR } from '../../utils/format';

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function CouponForm({ initial, onSubmit, onCancel }) {
  const now = new Date();
  const inMonth = new Date(now.getTime() + 30 * 864e5);
  const [f, setF] = useState({
    code: initial?.code || '',
    description: initial?.description || '',
    type: initial?.type || 'percentage',
    value: initial?.value ?? '',
    maxDiscount: initial?.maxDiscount ?? '',
    minOrderValue: initial?.minOrderValue ?? 0,
    startsAt: toLocalInput(initial?.startsAt || now.toISOString()),
    expiresAt: toLocalInput(initial?.expiresAt || inMonth.toISOString()),
    maxUses: initial?.maxUses ?? '',
    isActive: initial?.isActive ?? true,
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    const code = f.code.trim().toUpperCase();
    if (!initial && !/^[A-Z0-9]{3,20}$/.test(code)) errs.code = '3–20 letters or numbers';
    const value = Number(f.value);
    if (!Number.isInteger(value) || value < 1 || (f.type === 'percentage' ? value > 90 : value > 100000)) errs.value = f.type === 'percentage' ? 'Whole percent, 1–90' : 'Whole rupees, 1–100,000';
    if (f.type === 'percentage' && f.maxDiscount !== '' && (!Number.isInteger(Number(f.maxDiscount)) || Number(f.maxDiscount) < 1)) errs.maxDiscount = 'Whole rupees';
    if (!Number.isInteger(Number(f.minOrderValue)) || Number(f.minOrderValue) < 0) errs.minOrderValue = 'Whole rupees';
    // blank "Starts" = omit (server default); never call toISOString() on an invalid date.
    const hasStart = f.startsAt.trim() !== '';
    const starts = hasStart ? new Date(f.startsAt) : null;
    const expires = f.expiresAt.trim() ? new Date(f.expiresAt) : null;
    if (hasStart && Number.isNaN(starts.getTime())) errs.startsAt = 'Enter a valid start date and time, or leave it blank to start now';
    if (!expires || Number.isNaN(expires.getTime())) errs.expiresAt = 'Enter a valid expiry date and time';
    else if (expires <= new Date()) errs.expiresAt = 'Must be in the future';
    else if (starts && !errs.startsAt && expires <= starts) errs.expiresAt = 'Must be after the start';
    if (f.maxUses !== '' && (!Number.isInteger(Number(f.maxUses)) || Number(f.maxUses) < 1)) errs.maxUses = 'Whole number ≥ 1, or blank for unlimited';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const body = {
      description: f.description.trim(),
      type: f.type,
      value,
      minOrderValue: Number(f.minOrderValue),
      maxDiscount: f.type === 'percentage' && f.maxDiscount !== '' ? Number(f.maxDiscount) : null,
      expiresAt: expires.toISOString(),
      maxUses: f.maxUses === '' ? null : Number(f.maxUses),
      isActive: f.isActive,
    };
    if (starts) body.startsAt = starts.toISOString();
    if (!initial) body.code = code;
    setSaving(true);
    try {
      await onSubmit(body);
    } catch (err) {
      const fe = fieldErrors(err);
      if (err.code === 'COUPON_EXISTS') fe.code = 'This code already exists';
      setErrors(Object.keys(fe).length ? fe : { root: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field label="Code" error={errors.code} hint={initial ? 'Codes can’t be changed' : undefined} required>
        <input className="input font-mono uppercase" value={f.code} disabled={!!initial} maxLength={20} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
      </Field>
      <Field label="Type">
        <select className="input" value={f.type} onChange={(e) => set({ type: e.target.value, maxDiscount: '' })}>
          <option value="percentage">Percentage off</option>
          <option value="flat">Flat rupees off</option>
        </select>
      </Field>
      <Field label="Description" className="sm:col-span-2" error={errors.description}>
        <input className="input" value={f.description} maxLength={120} onChange={(e) => set({ description: e.target.value })} placeholder="10% off your first order" />
      </Field>
      <Field label={f.type === 'percentage' ? 'Percent off' : 'Rupees off'} error={errors.value} required>
        <input className="input" inputMode="numeric" value={f.value} onChange={(e) => set({ value: e.target.value.replace(/\D/g, '') })} />
      </Field>
      {f.type === 'percentage' ? (
        <Field label="Max discount (Rs., optional)" error={errors.maxDiscount}>
          <input className="input" inputMode="numeric" value={f.maxDiscount} onChange={(e) => set({ maxDiscount: e.target.value.replace(/\D/g, '') })} />
        </Field>
      ) : (
        <div />
      )}
      <Field label="Minimum subtotal (Rs.)" error={errors.minOrderValue}>
        <input className="input" inputMode="numeric" value={f.minOrderValue} onChange={(e) => set({ minOrderValue: e.target.value.replace(/\D/g, '') })} />
      </Field>
      <Field label="Max uses (blank = unlimited)" error={errors.maxUses}>
        <input className="input" inputMode="numeric" value={f.maxUses} onChange={(e) => set({ maxUses: e.target.value.replace(/\D/g, '') })} />
      </Field>
      <Field label="Starts" error={errors.startsAt} hint="Leave blank to start immediately">
        <input className="input" type="datetime-local" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
      </Field>
      <Field label="Expires" error={errors.expiresAt} required>
        <input className="input" type="datetime-local" value={f.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} />
      </Field>
      <div className="sm:col-span-2">
        <Toggle checked={f.isActive} onChange={(isActive) => set({ isActive })} label="Active" />
      </div>
      {errors.root && <p className="text-sm text-danger sm:col-span-2">{errors.root}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" loading={saving}>
          {initial ? 'Save changes' : 'Create code'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function couponState(c) {
  if (c.isExpired) return { tone: 'neutral', label: 'Expired' };
  if (!c.isActive) return { tone: 'neutral', label: 'Inactive' };
  if (c.isExhausted) return { tone: 'honey', label: 'Used up' };
  if (new Date(c.startsAt) > new Date()) return { tone: 'honey', label: 'Scheduled' };
  return { tone: 'sage', label: 'Active' };
}

export default function Coupons() {
  const toast = useToast();
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search.trim().toUpperCase(), 300);
  const list = useApi(() => couponsApi.list({ page, limit: 20, status, search: debounced }), [page, status, debounced]);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const replace = (c) => list.setData((rows) => (rows || []).map((r) => (r._id === c._id ? c : r)));

  const save = async (body) => {
    if (editing === 'new') {
      const res = await couponsApi.create(body);
      toast.success(res.message || 'Coupon created');
      list.reload();
    } else {
      const res = await couponsApi.update(editing._id, body);
      replace(res.data.coupon);
      toast.success(res.message || 'Coupon updated');
    }
    setEditing(null);
  };

  const toggleActive = async (c, isActive) => {
    try {
      const res = await couponsApi.update(c._id, { isActive });
      replace(res.data.coupon);
    } catch (err) {
      toast.error(err);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await couponsApi.remove(deleting._id);
      toast.success('Coupon deleted');
      setDeleting(null);
      list.reload();
    } catch (err) {
      toast.error(err.code === 'COUPON_IN_USE' ? 'This code has already been used — deactivate it instead.' : err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <AdminPageHeader title="Promo codes" description="Discounts customers can apply at checkout." actions={<Button onClick={() => setEditing('new')}><Plus className="size-4" /> New code</Button>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Coupon status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
            { value: 'expired', label: 'Expired' },
          ]}
        />
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search code" className="w-56" />
      </div>
      <div className="card">
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <TableSkeleton cols={6} />
        ) : !list.data?.length ? (
          <EmptyState compact icon={TicketPercent} title="No promo codes" description="Create a code to reward loyal customers." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Discount</Th>
                <Th>Min. order</Th>
                <Th>Usage</Th>
                <Th>Valid</Th>
                <Th>Status</Th>
                <Th>Active</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((c) => {
                const st = couponState(c);
                return (
                  <tr key={c._id} className="hover:bg-cream/40">
                    <Td>
                      <p className="font-mono font-bold">{c.code}</p>
                      <p className="max-w-56 truncate text-xs text-muted">{c.description}</p>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {c.type === 'percentage' ? `${c.value}%` : formatNPR(c.value)}
                      {c.maxDiscount ? <span className="block text-xs text-muted">max {formatNPR(c.maxDiscount)}</span> : null}
                    </Td>
                    <Td className="tabular-nums">{c.minOrderValue ? formatNPR(c.minOrderValue) : '—'}</Td>
                    <Td className="tabular-nums">
                      {c.usedCount}
                      {c.maxUses ? ` / ${c.maxUses}` : ' / ∞'}
                    </Td>
                    <Td className="text-xs whitespace-nowrap">
                      {formatDate(c.startsAt)} – {formatDate(c.expiresAt)}
                    </Td>
                    <Td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </Td>
                    <Td>
                      <Toggle srOnlyLabel label={`${c.code} active`} checked={c.isActive} onChange={(v) => toggleActive(c, v)} />
                    </Td>
                    <Td className="text-right whitespace-nowrap">
                      <Button size="icon-sm" variant="ghost" onClick={() => setEditing(c)} aria-label={`Edit ${c.code}`}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button size="icon-sm" variant="danger-ghost" onClick={() => setDeleting(c)} aria-label={`Delete ${c.code}`} disabled={c.usedCount > 0} title={c.usedCount > 0 ? 'Used codes can only be deactivated' : undefined}>
                        <Trash2 className="size-4" />
                      </Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pagination className="p-4" pagination={list.meta?.pagination} onChange={setPage} />
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New promo code' : `Edit ${editing?.code}`} size="lg">
        {editing && <CouponForm key={editing === 'new' ? 'new' : editing._id} initial={editing === 'new' ? null : editing} onSubmit={save} onCancel={() => setEditing(null)} />}
      </Modal>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy} title={`Delete ${deleting?.code}?`} description="This promo code will be permanently deleted." confirmLabel="Delete" />
    </div>
  );
}
