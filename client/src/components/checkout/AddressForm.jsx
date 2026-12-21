import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Field from '../ui/Field';
import Button from '../ui/Button';
import { PHONE_RULE } from '../../config/business';
import { fieldErrors } from '../../api/client';
import { useSettings } from '../../context/SettingsContext';
import { listLabel } from '../../utils/settings';
import { LoadingBlock } from '../ui/Skeleton';
import ErrorState from '../ui/ErrorState';

// SPEC US-A6 AC1; cities come from settings.serviceableCities (SPEC §17.4) — the server re-validates.
const buildSchema = (cities) => z.object({
  label: z.string().trim().min(1, 'Give this address a label').max(30, 'Up to 30 characters'),
  fullName: z.string().trim().min(2, 'Enter the recipient’s name').max(60, 'Up to 60 characters'),
  phone: z.string().trim().regex(PHONE_RULE, 'Enter a valid Nepali mobile number (98XXXXXXXX)'),
  street: z.string().trim().min(3, 'Enter a street / house').max(120, 'Up to 120 characters'),
  area: z.string().trim().min(2, 'Enter the area, e.g. Baneshwor').max(60, 'Up to 60 characters'),
  city: z.string().refine((c) => cities.includes(c), { message: cities.length ? `We deliver within ${listLabel(cities)}` : 'Delivery is not available right now' }),
  landmark: z.string().trim().max(120, 'Up to 120 characters'),
  isDefault: z.boolean(),
});

const EMPTY = { label: 'Home', fullName: '', phone: '', street: '', area: '', city: '', landmark: '', isDefault: false };

/** Waits for settings (no hardcoded city list), then renders the form. */
export default function AddressForm(props) {
  const { settings, loading, error, reload } = useSettings();
  if (loading) return <LoadingBlock lines={4} />;
  if (!settings) return <ErrorState title="We couldn’t load delivery areas" error={error} onRetry={reload} />;
  return <AddressFormInner {...props} cities={settings.serviceableCities || []} />;
}

function AddressFormInner({ initial, defaultName = '', defaultPhone = '', onSubmit, onCancel, submitLabel = 'Save address', showDefault = true, cities }) {
  const schema = useMemo(() => buildSchema(cities), [cities]);
  const initialCity = initial?.city && cities.includes(initial.city) ? initial.city : cities.length === 1 ? cities[0] : '';
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: initial
      ? { ...EMPTY, ...initial, city: initialCity, landmark: initial.landmark || '' }
      : { ...EMPTY, city: initialCity, fullName: defaultName, phone: defaultPhone || '' },
  });

  const submit = async (values) => {
    try {
      await onSubmit(values);
    } catch (err) {
      const fe = fieldErrors(err);
      Object.entries(fe).forEach(([k, m]) => setError(k, { message: m }));
      if (!Object.keys(fe).length) setError('root', { message: err.message });
    }
  };

  return (
    <form onSubmit={handleSubmit(submit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field label="Label" error={errors.label?.message} required>
        <input className="input" placeholder="Home, Office…" {...register('label')} />
      </Field>
      <Field label="Recipient name" error={errors.fullName?.message} required>
        <input className="input" autoComplete="name" {...register('fullName')} />
      </Field>
      <Field label="Mobile number" error={errors.phone?.message} required>
        <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" {...register('phone')} />
      </Field>
      <Field label="City" error={errors.city?.message} required>
        <select className="input" {...register('city')}>
          <option value="" disabled>
            {initial?.city && !cities.includes(initial.city) ? `${initial.city} — no longer served, pick another` : 'Choose a city'}
          </option>
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Street / house" error={errors.street?.message} required className="sm:col-span-2">
        <input className="input" autoComplete="address-line1" placeholder="House 12, Ganesh Marg" {...register('street')} />
      </Field>
      <Field label="Area" error={errors.area?.message} required>
        <input className="input" placeholder="Baneshwor" {...register('area')} />
      </Field>
      <Field label="Landmark (optional)" error={errors.landmark?.message}>
        <input className="input" placeholder="Near Everest Bank" {...register('landmark')} />
      </Field>
      {showDefault && (
        <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
          <input type="checkbox" className="size-4 accent-terracotta" {...register('isDefault')} /> Make this my default address
        </label>
      )}
      {errors.root && <p className="text-sm font-medium text-danger sm:col-span-2">{errors.root.message}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" loading={isSubmitting}>
          {submitLabel}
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
