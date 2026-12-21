import { useState } from 'react';
import { Plus, Trash2, Info } from 'lucide-react';
import SlideOverDrawer from '../ui/SlideOverDrawer';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Toggle from '../ui/Toggle';
import TagInput from './TagInput';
import ImageManager from './ImageManager';
import { productsApi } from '../../api/services';
import { fieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useSettings } from '../../context/SettingsContext';
import { ALLERGENS, DIETARY_TAGS, FIELD_LIMITS } from '../../config/business';

const blank = (categories, defaultLeadTimeHours) => ({
  name: '',
  description: '',
  category: categories[0]?._id || '',
  variants: [{ label: '', weightGrams: '', price: '' }],
  flavors: [],
  sponges: [],
  frostings: [],
  allowsInscription: false,
  dietaryTags: [],
  allergens: [],
  ingredients: [],
  tags: [],
  shelfLifeDays: 2,
  leadTimeHours: defaultLeadTimeHours ?? 0,
  stock: 10,
  isActive: true,
  isFeatured: false,
  isSeasonal: false,
});

function fromProduct(p) {
  return {
    name: p.name,
    description: p.description || '',
    category: p.category?._id || p.category || '',
    variants: (p.variants || []).map((v) => ({ _id: v._id, label: v.label, weightGrams: v.weightGrams ?? '', price: v.price })),
    flavors: p.flavors || [],
    sponges: p.sponges || [],
    frostings: p.frostings || [],
    allowsInscription: !!p.allowsInscription,
    dietaryTags: p.dietaryTags || [],
    allergens: p.allergens || [],
    ingredients: p.ingredients || [],
    tags: p.tags || [],
    shelfLifeDays: p.shelfLifeDays ?? 0,
    leadTimeHours: p.leadTimeHours ?? 0,
    stock: p.stock ?? 0,
    isActive: p.isActive !== false,
    isFeatured: !!p.isFeatured,
    isSeasonal: !!p.isSeasonal,
  };
}

const int = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

function validate(f) {
  const e = {};
  if (f.name.trim().length < 2 || f.name.trim().length > 100) e.name = 'Name must be 2–100 characters';
  if (f.description.trim().length < 10 || f.description.trim().length > FIELD_LIMITS.productDescription) e.description = `Description must be 10–${FIELD_LIMITS.productDescription} characters`;
  if (!f.category) e.category = 'Choose a category';
  if (!f.variants.length || f.variants.length > 6) e.variants = 'Add 1–6 variants';
  const labels = new Set();
  f.variants.forEach((v, i) => {
    const l = v.label.trim().toLowerCase();
    if (!l) e[`variants.${i}.label`] = 'Label required';
    else if (labels.has(l)) e[`variants.${i}.label`] = 'Labels must be unique';
    labels.add(l);
    const price = int(v.price);
    if (!Number.isInteger(price) || price < 1 || price > 100000) e[`variants.${i}.price`] = 'Whole rupees, 1–100,000';
    if (v.weightGrams !== '' && (!Number.isInteger(int(v.weightGrams)) || int(v.weightGrams) < 1)) e[`variants.${i}.weightGrams`] = 'Whole grams';
  });
  const checkInt = (k, min, max) => {
    const n = int(f[k]);
    if (!Number.isInteger(n) || n < min || n > max) e[k] = `Whole number ${min}–${max}`;
  };
  checkInt('shelfLifeDays', 0, 60);
  checkInt('leadTimeHours', 0, 168);
  checkInt('stock', 0, 9999);
  return e;
}

function toBody(f) {
  return {
    name: f.name.trim(),
    description: f.description.trim(),
    category: f.category,
    variants: f.variants.map((v) => {
      const out = { label: v.label.trim(), price: Number(v.price) };
      if (v._id) out._id = v._id;
      if (v.weightGrams !== '') out.weightGrams = Number(v.weightGrams);
      return out;
    }),
    flavors: f.flavors,
    sponges: f.sponges,
    frostings: f.frostings,
    allowsInscription: f.allowsInscription,
    dietaryTags: f.dietaryTags,
    allergens: f.allergens,
    ingredients: f.ingredients,
    tags: f.tags,
    shelfLifeDays: Number(f.shelfLifeDays),
    leadTimeHours: Number(f.leadTimeHours),
    stock: Number(f.stock),
    isActive: f.isActive,
    isFeatured: f.isFeatured,
    isSeasonal: f.isSeasonal,
  };
}

function CheckboxGroup({ legend, options, value, onChange }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <label key={o} className={`cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-medium transition ${on ? 'border-sage bg-sage-light text-sage' : 'border-line bg-white text-ink-soft hover:border-ink/30'}`}>
              <input type="checkbox" className="sr-only" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])} />
              {o}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Add/edit drawer. Remount with a `key` per product so state initialises from props. */
export default function ProductFormDrawer({ open, onClose, product, categories, onSaved }) {
  const toast = useToast();
  const { settings } = useSettings();
  const [current, setCurrent] = useState(product);
  // New products prefill the store's default lead time (settings.defaultLeadTimeHours, SPEC §17.1).
  const [form, setForm] = useState(() => (product ? fromProduct(product) : blank(categories, settings?.defaultLeadTimeHours)));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setVariant = (i, patch) => set({ variants: form.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) });

  const save = async (e) => {
    e.preventDefault();
    const errs = validate(form);
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const res = current ? await productsApi.update(current._id, toBody(form)) : await productsApi.create(toBody(form));
      const saved = res.data.product;
      toast.success(res.message || 'Product saved');
      onSaved(saved);
      if (!current) {
        // Stay open so images can be uploaded straight away.
        setCurrent(saved);
        setForm(fromProduct(saved));
      } else {
        onClose();
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      width="max-w-2xl"
      title={current ? `Edit ${current.name}` : 'New product'}
      subtitle={current ? 'Changes go live immediately.' : 'Save details first, then add photos.'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {current && !product ? 'Done' : 'Cancel'}
          </Button>
          <Button type="submit" form="product-form" loading={saving}>
            {current ? 'Save changes' : 'Create product'}
          </Button>
        </div>
      }
    >
      <form id="product-form" onSubmit={save} className="space-y-8 p-5 sm:p-6" noValidate>
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Photos</h3>
          {current ? (
            <ImageManager
              product={current}
              onChange={(p) => {
                setCurrent(p);
                onSaved(p);
              }}
            />
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-cream px-3 py-2.5 text-sm text-muted">
              <Info className="size-4" aria-hidden /> Create the product to enable image uploads.
            </p>
          )}
        </section>

        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Details</h3>
          <Field label="Name" error={errors.name} required>
            <input className="input" value={form.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Description" error={errors.description} required hint={`${form.description.length}/${FIELD_LIMITS.productDescription}`}>
            <textarea className="input min-h-28" value={form.description} maxLength={FIELD_LIMITS.productDescription} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <Field label="Category" error={errors.category} required>
            <select className="input" value={form.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">Select…</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                  {c.isActive === false ? ' (inactive)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">Sizes & prices (NPR)</h3>
            <Button size="xs" variant="secondary" disabled={form.variants.length >= 6} onClick={() => set({ variants: [...form.variants, { label: '', weightGrams: '', price: '' }] })}>
              <Plus className="size-3.5" /> Add variant
            </Button>
          </div>
          {errors.variants && <p className="text-xs font-medium text-danger">{errors.variants}</p>}
          <div className="space-y-2">
            {form.variants.map((v, i) => (
              <div key={v._id || i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2">
                <Field error={errors[`variants.${i}.label`]}>
                  <input className="input" aria-label={`Variant ${i + 1} label`} placeholder="1kg" value={v.label} maxLength={40} onChange={(e) => setVariant(i, { label: e.target.value })} />
                </Field>
                <Field error={errors[`variants.${i}.weightGrams`]}>
                  <input className="input" aria-label={`Variant ${i + 1} weight in grams`} placeholder="Grams (opt.)" inputMode="numeric" value={v.weightGrams} onChange={(e) => setVariant(i, { weightGrams: e.target.value.replace(/\D/g, '') })} />
                </Field>
                <Field error={errors[`variants.${i}.price`]}>
                  <input className="input" aria-label={`Variant ${i + 1} price in rupees`} placeholder="Rs." inputMode="numeric" value={v.price} onChange={(e) => setVariant(i, { price: e.target.value.replace(/\D/g, '') })} />
                </Field>
                <button type="button" onClick={() => set({ variants: form.variants.filter((_, j) => j !== i) })} disabled={form.variants.length <= 1} className="mt-1.5 rounded-lg p-2 text-muted hover:bg-danger-light hover:text-danger disabled:opacity-30" aria-label={`Remove variant ${i + 1}`}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Customer options</h3>
          <p className="-mt-2 text-xs text-muted">If a list has values, customers must pick one. Press Enter after each.</p>
          <Field label="Flavours">
            <TagInput value={form.flavors} onChange={(flavors) => set({ flavors })} placeholder="Dark Chocolate…" />
          </Field>
          <Field label="Sponges">
            <TagInput value={form.sponges} onChange={(sponges) => set({ sponges })} placeholder="Vanilla…" />
          </Field>
          <Field label="Frostings">
            <TagInput value={form.frostings} onChange={(frostings) => set({ frostings })} placeholder="Buttercream…" />
          </Field>
          <Toggle checked={form.allowsInscription} onChange={(allowsInscription) => set({ allowsInscription })} label={`Allow a free cake inscription${settings ? ` (up to ${settings.inscriptionMaxLength} chars)` : ''}`} />
        </section>

        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Dietary & allergens</h3>
          <CheckboxGroup legend="Dietary tags" options={DIETARY_TAGS} value={form.dietaryTags} onChange={(dietaryTags) => set({ dietaryTags })} />
          <CheckboxGroup legend="Contains allergens" options={ALLERGENS} value={form.allergens} onChange={(allergens) => set({ allergens })} />
          <Field label="Ingredients">
            <TagInput value={form.ingredients} onChange={(ingredients) => set({ ingredients })} max={30} maxLength={60} placeholder="Flour, butter…" />
          </Field>
          <Field label="Search tags">
            <TagInput value={form.tags} onChange={(tags) => set({ tags })} max={15} maxLength={30} placeholder="birthday, chocolate…" />
          </Field>
        </section>

        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Inventory & visibility</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Today’s stock" error={errors.stock}>
              <input className="input" inputMode="numeric" value={form.stock} onChange={(e) => set({ stock: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="Lead time (hours)" error={errors.leadTimeHours} hint="0 = same day">
              <input className="input" inputMode="numeric" value={form.leadTimeHours} onChange={(e) => set({ leadTimeHours: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="Shelf life (days)" error={errors.shelfLifeDays}>
              <input className="input" inputMode="numeric" value={form.shelfLifeDays} onChange={(e) => set({ shelfLifeDays: e.target.value.replace(/\D/g, '') })} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label="Active (visible in shop)" />
            <Toggle checked={form.isFeatured} onChange={(isFeatured) => set({ isFeatured })} label="Featured" />
            <Toggle checked={form.isSeasonal} onChange={(isSeasonal) => set({ isSeasonal })} label="Seasonal" />
          </div>
        </section>
      </form>
    </SlideOverDrawer>
  );
}
