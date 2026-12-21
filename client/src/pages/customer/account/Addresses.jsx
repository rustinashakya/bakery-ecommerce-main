import { useState } from 'react';
import { MapPin, Plus, Pencil, Trash2, Star } from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import EmptyState from '../../../components/ui/EmptyState';
import ErrorState from '../../../components/ui/ErrorState';
import Skeleton from '../../../components/ui/Skeleton';
import AddressForm from '../../../components/checkout/AddressForm';
import useApi from '../../../hooks/useApi';
import { authApi } from '../../../api/services';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { useSettings } from '../../../context/SettingsContext';
import { listLabel } from '../../../utils/settings';

export default function Addresses() {
  const { user } = useAuth();
  const toast = useToast();
  const { settings, limits } = useSettings();
  const maxAddresses = limits?.maxAddresses;
  const { data, loading, error, reload, setData } = useApi(() => authApi.addresses(), [], { refetchOnFocus: true });
  const [editing, setEditing] = useState(null); // null | 'new' | address
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = data?.addresses || [];

  const save = async (values) => {
    const res = editing === 'new' ? await authApi.addAddress(values) : await authApi.updateAddress(editing._id, values);
    setData(res.data);
    setEditing(null);
    toast.success(res.message || 'Address saved');
  };

  const makeDefault = async (a) => {
    try {
      const res = await authApi.updateAddress(a._id, { isDefault: true });
      setData(res.data);
      toast.success(`${a.label} is now your default address`);
    } catch (err) {
      toast.error(err);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await authApi.deleteAddress(deleting._id);
      setData(res.data);
      setDeleting(null);
      toast.success('Address removed');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Addresses</h2>
          <p className="text-sm text-muted">
            {list.length}
            {maxAddresses ? `/${maxAddresses}` : ''} saved
            {settings?.deliveryEnabled && settings.serviceableCities?.length ? ` · delivery within ${listLabel(settings.serviceableCities)}` : ''}
          </p>
        </div>
        <Button onClick={() => setEditing('new')} disabled={!maxAddresses || list.length >= maxAddresses}>
          <Plus className="size-4" /> Add address
        </Button>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : !list.length ? (
        <EmptyState icon={MapPin} title="No saved addresses" description="Save your home or office for one-tap checkout." action={<Button onClick={() => setEditing('new')}>Add your first address</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((a) => (
            <div key={a._id} className={`card flex flex-col p-5 ${a.isDefault ? 'border-terracotta/40' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{a.label}</p>
                <span className="flex gap-1.5">
                  {a.serviceable === false && <Badge tone="danger">Outside delivery area</Badge>}
                  {a.isDefault && <Badge tone="terracotta">Default</Badge>}
                </span>
              </div>
              <p className="mt-2 text-sm text-ink-soft">
                {a.fullName} · {a.phone}
              </p>
              <p className="text-sm text-muted">
                {a.street}, {a.area}, {a.city}
                {a.landmark ? ` — ${a.landmark}` : ''}
              </p>
              <div className="mt-4 flex flex-wrap gap-1 border-t border-line pt-3">
                <Button size="xs" variant="ghost" onClick={() => setEditing(a)}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {!a.isDefault && (
                  <Button size="xs" variant="ghost" onClick={() => makeDefault(a)}>
                    <Star className="size-3.5" /> Make default
                  </Button>
                )}
                <Button size="xs" variant="danger-ghost" onClick={() => setDeleting(a)}>
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add an address' : 'Edit address'} size="lg">
        {editing && (
          <AddressForm
            key={editing === 'new' ? 'new' : editing._id}
            initial={editing === 'new' ? null : editing}
            defaultName={user?.name}
            defaultPhone={user?.phone}
            onSubmit={save}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title="Remove this address?"
        description={deleting ? `${deleting.label}: ${deleting.street}, ${deleting.area} will be removed from your address book. Past orders are not affected.` : ''}
        confirmLabel="Remove"
      />
    </div>
  );
}
