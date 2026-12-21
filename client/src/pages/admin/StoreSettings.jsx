import { useMemo, useState } from 'react';
import { Plus, Trash2, Save, Truck, CalendarClock, Store, Megaphone, Wrench, AlertTriangle } from 'lucide-react';
import { AdminPageHeader } from '../../components/admin/AdminUI';
import TagInput from '../../components/admin/TagInput';
import Button from '../../components/ui/Button';
import Field from '../../components/ui/Field';
import Toggle from '../../components/ui/Toggle';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBlock } from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import { adminApi } from '../../api/services';
import { fieldErrors } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useSettings } from '../../context/SettingsContext';
import { CANCELLABLE_STATUS_OPTIONS } from '../../config/business';
import { formatDateTime } from '../../utils/format';

// Client-side mirror of contract §13.14 ranges (the server validates the merged result authoritatively).
const RANGES = {
  deliveryFee: [0, 5e3],
  freeDeliveryThreshold: [0, 1e5],
  minDeliveryOrder: [0, 1e5],
  defaultLeadTimeHours: [0, 168],
  minPrepHours: [0, 72],
  bookingWindowDays: [1, 60],
  slotCapacity: [1, 5e2],
  lowStockThreshold: [0, 1e3],
  inscriptionMaxLength: [10, 120],
  onlinePaymentWindowMinutes: [10, 120],
};
const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_RE = /^\+?[0-9 -]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HTTPS_RE = /^https:\/\/\S+$/;
const COUPON_RE = /^[A-Z0-9]{3,20}$/;
const isLinkOk = (v) => !v || (v.startsWith('/') && !v.startsWith('//')) || HTTPS_RE.test(v);
const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** API settings → form state (numbers as strings so inputs can be edited freely; VAT as a percentage). */
function toForm(s) {
  const str = (v) => (v === null || v === undefined ? '' : String(v));
  return {
    deliveryEnabled: !!s.deliveryEnabled,
    pickupEnabled: !!s.pickupEnabled,
    deliveryFee: str(s.deliveryFee),
    freeDeliveryOn: s.freeDeliveryThreshold !== null && s.freeDeliveryThreshold !== undefined,
    freeDeliveryThreshold: str(s.freeDeliveryThreshold),
    minDeliveryOrder: str(s.minDeliveryOrder),
    taxPercent: typeof s.taxRate === 'number' ? String(Number((s.taxRate * 100).toFixed(2))) : '',
    pricesIncludeTax: !!s.pricesIncludeTax,
    serviceableCities: [...(s.serviceableCities || [])],
    esewaAvailable: s.esewaAvailable !== false, // false = switched off on the server: no toggle, never sent back
    esewaEnabled: !!s.esewaEnabled,
    stripeAvailable: s.stripeAvailable === true, // false = no Stripe key on the server: hint instead of the toggle
    stripeEnabled: !!s.stripeEnabled,
    khaltiEnabled: s.khaltiEnabled !== false,
    codEnabled: !!s.codEnabled,
    defaultLeadTimeHours: str(s.defaultLeadTimeHours),
    minPrepHours: str(s.minPrepHours),
    bookingWindowDays: str(s.bookingWindowDays),
    slotCapacity: str(s.slotCapacity),
    deliverySlots: [...(s.deliverySlots || [])],
    pickupSlots: [...(s.pickupSlots || [])],
    storeName: s.storeName || '',
    pickupAddress: s.pickupAddress || '',
    storeHoursText: s.storeHoursText || '',
    contact: { phone: '', email: '', whatsapp: '', ...(s.contact || {}) },
    social: { instagram: '', facebook: '', tiktok: '', ...(s.social || {}) },
    announcement: { enabled: false, text: '', linkUrl: '', linkLabel: '', ...(s.announcement || {}) },
    seasonalBanner: { enabled: false, eyebrow: '', title: '', body: '', couponCode: '', ctaLabel: '', ctaUrl: '', ...(s.seasonalBanner || {}) },
    lowStockThreshold: str(s.lowStockThreshold),
    inscriptionMaxLength: str(s.inscriptionMaxLength),
    customerCancellableStatuses: [...(s.customerCancellableStatuses || [])],
    onlinePaymentWindowMinutes: str(s.onlinePaymentWindowMinutes ?? s.esewaPaymentWindowMinutes), // v1.3 rename (old field as fallback)
  };
}

/** Form state → PUT body (contract §13.14 field names). */
function toBody(f) {
  const n = (v) => Number(v);
  const trimObj = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  return {
    deliveryEnabled: f.deliveryEnabled,
    pickupEnabled: f.pickupEnabled,
    deliveryFee: n(f.deliveryFee),
    freeDeliveryThreshold: f.freeDeliveryOn ? n(f.freeDeliveryThreshold) : null,
    minDeliveryOrder: n(f.minDeliveryOrder),
    taxRate: Math.round(n(f.taxPercent) * 100) / 1e4, // percent → fraction, max 4 decimals
    pricesIncludeTax: f.pricesIncludeTax,
    serviceableCities: f.serviceableCities.map((c) => c.trim()).filter(Boolean),
    ...(f.esewaAvailable && { esewaEnabled: f.esewaEnabled }),
    ...(f.stripeAvailable && { stripeEnabled: f.stripeEnabled }),
    khaltiEnabled: f.khaltiEnabled,
    codEnabled: f.codEnabled,
    defaultLeadTimeHours: n(f.defaultLeadTimeHours),
    minPrepHours: n(f.minPrepHours),
    bookingWindowDays: n(f.bookingWindowDays),
    slotCapacity: n(f.slotCapacity),
    deliverySlots: f.deliverySlots,
    pickupSlots: f.pickupSlots,
    storeName: f.storeName.trim(),
    pickupAddress: f.pickupAddress.trim(),
    storeHoursText: f.storeHoursText.trim(),
    contact: trimObj(f.contact),
    social: trimObj(f.social),
    announcement: trimObj(f.announcement),
    seasonalBanner: { ...trimObj(f.seasonalBanner), couponCode: f.seasonalBanner.couponCode.trim().toUpperCase() },
    lowStockThreshold: n(f.lowStockThreshold),
    inscriptionMaxLength: n(f.inscriptionMaxLength),
    customerCancellableStatuses: f.customerCancellableStatuses,
    onlinePaymentWindowMinutes: n(f.onlinePaymentWindowMinutes),
  };
}

function validateSlots(list, key, e) {
  if (list.length < 1 || list.length > 12) e[key] = 'Add between 1 and 12 slots';
  const parsed = [];
  list.forEach((slot, i) => {
    if (!SLOT_RE.test(slot)) return void (e[`${key}.${i}`] = 'Use HH:MM–HH:MM (24h)');
    const [a, b] = slot.split('-').map(toMin);
    if (a >= b) return void (e[`${key}.${i}`] = 'Start must be before end');
    if (b - a < 30) return void (e[`${key}.${i}`] = 'At least 30 minutes long');
    if (list.indexOf(slot) !== i) return void (e[`${key}.${i}`] = 'Duplicate slot');
    parsed.push({ i, a, b, slot });
  });
  parsed.sort((x, y) => x.a - y.a);
  for (let k = 1; k < parsed.length; k += 1) {
    if (parsed[k].a < parsed[k - 1].b && !e[`${key}.${parsed[k].i}`]) e[`${key}.${parsed[k].i}`] = `Overlaps ${parsed[k - 1].slot}`;
  }
}

/** Mirrors SPEC §17.2 cross-field rules; keys are the same dotted paths the server uses in details[].field. */
function validate(f) {
  const e = {};
  const body = toBody(f);
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (key === 'freeDeliveryThreshold' && !f.freeDeliveryOn) continue;
    const raw = f[key];
    const v = Number(raw);
    if (raw === '' || !Number.isInteger(v) || v < min || v > max) e[key] = `Whole number ${min}–${max}`;
  }
  const tax = Number(f.taxPercent);
  if (f.taxPercent === '' || !Number.isFinite(tax) || tax < 0 || tax > 50) e.taxRate = 'Percentage 0–50';
  else if (!/^\d+(\.\d{1,2})?$/.test(f.taxPercent)) e.taxRate = 'Up to 2 decimal places (e.g. 13 or 12.5)';
  if (!f.deliveryEnabled && !f.pickupEnabled) e.pickupEnabled = 'Enable delivery or pickup';
  if (!f.stripeEnabled && !f.esewaEnabled && !f.khaltiEnabled && !f.codEnabled) {
    e.codEnabled = `Enable at least one of ${[f.stripeAvailable && 'card', f.esewaAvailable && 'eSewa', 'Khalti'].filter(Boolean).join(', ')} or cash on delivery`;
  }
  const cities = body.serviceableCities;
  if (f.deliveryEnabled && cities.length < 1) e.serviceableCities = 'Add at least one city while delivery is on';
  else if (cities.length > 20) e.serviceableCities = 'Up to 20 cities';
  else if (cities.some((c) => c.length < 2 || c.length > 40)) e.serviceableCities = 'Each city must be 2–40 characters';
  else if (new Set(cities.map((c) => c.toLowerCase())).size !== cities.length) e.serviceableCities = 'Cities must be unique';
  validateSlots(f.deliverySlots, 'deliverySlots', e);
  validateSlots(f.pickupSlots, 'pickupSlots', e);
  if (body.storeName.length < 2 || body.storeName.length > 60) e.storeName = '2–60 characters';
  if (body.pickupAddress.length < 5 || body.pickupAddress.length > 200) e.pickupAddress = '5–200 characters';
  if (body.storeHoursText.length > 120) e.storeHoursText = 'Up to 120 characters';
  if (body.contact.phone && !PHONE_RE.test(body.contact.phone)) e['contact.phone'] = 'Digits, spaces or dashes (7–20), optional +';
  if (body.contact.whatsapp && !PHONE_RE.test(body.contact.whatsapp)) e['contact.whatsapp'] = 'Digits, spaces or dashes (7–20), optional +';
  if (body.contact.email && !EMAIL_RE.test(body.contact.email)) e['contact.email'] = 'Enter a valid email';
  for (const k of ['instagram', 'facebook', 'tiktok']) {
    if (body.social[k] && !HTTPS_RE.test(body.social[k])) e[`social.${k}`] = 'Must be an https:// URL';
  }
  const a = body.announcement;
  if (a.enabled && a.text.length < 3) e['announcement.text'] = 'Write at least 3 characters to show the bar';
  if (a.text.length > 160) e['announcement.text'] = 'Up to 160 characters';
  if (!isLinkOk(a.linkUrl)) e['announcement.linkUrl'] = 'Use a path starting with / or an https:// URL';
  if (a.linkUrl && !a.linkLabel) e['announcement.linkLabel'] = 'Add link text';
  const b = body.seasonalBanner;
  if (b.enabled && !b.title) e['seasonalBanner.title'] = 'A title is required while the banner is on';
  if (b.couponCode && !COUPON_RE.test(b.couponCode)) e['seasonalBanner.couponCode'] = '3–20 letters or numbers';
  if (!isLinkOk(b.ctaUrl)) e['seasonalBanner.ctaUrl'] = 'Use a path starting with / or an https:// URL';
  return e;
}

const SECTION_OF = (key) => {
  if (/^(deliveryEnabled|pickupEnabled|deliveryFee|freeDelivery|minDeliveryOrder|taxRate|pricesIncludeTax|serviceableCities|stripeEnabled|esewaEnabled|khaltiEnabled|codEnabled)/.test(key)) return 'Delivery & pricing';
  if (/^(defaultLeadTimeHours|minPrepHours|bookingWindowDays|slotCapacity|deliverySlots|pickupSlots)/.test(key)) return 'Scheduling & slots';
  if (/^(storeName|pickupAddress|storeHoursText|contact|social)/.test(key)) return 'Store info & contact';
  if (/^(announcement|seasonalBanner)/.test(key)) return 'Announcements';
  return 'Operations';
};

function Section({ id, icon: Icon, title, description, children }) {
  return (
    <section id={id} className="card scroll-mt-24 p-5 sm:p-6" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="flex items-center gap-2.5 text-xl font-semibold">
        <Icon className="size-5 text-terracotta" aria-hidden /> {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5 grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function NumberField({ label, name, form, set, errors, hint, suffix, disabled }) {
  return (
    <Field label={label} error={errors[name]} hint={hint}>
      <div className="relative">
        <input
          className={`input ${suffix ? 'pr-16' : ''}`}
          inputMode="numeric"
          value={form[name]}
          disabled={disabled}
          onChange={(e) => set({ [name]: e.target.value.replace(/[^\d]/g, '').slice(0, 6) })}
        />
        {suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">{suffix}</span>}
      </div>
    </Field>
  );
}

function SlotEditor({ label, name, slots, onChange, errors }) {
  const update = (i, part, value) => {
    const next = [...slots];
    const [a = '', b = ''] = (next[i] || '-').split('-');
    next[i] = part === 0 ? `${value}-${b}` : `${a}-${value}`;
    onChange(next);
  };
  const sortSlots = () => onChange([...slots].sort((x, y) => x.localeCompare(y)));
  return (
    <fieldset className="sm:col-span-2">
      <legend className="label">{label}</legend>
      {errors[name] && <p className="mb-2 text-xs font-medium text-danger">{errors[name]}</p>}
      <ul className="space-y-2">
        {slots.map((slot, i) => {
          const [a = '', b = ''] = slot.split('-');
          const err = errors[`${name}.${i}`];
          return (
            <li key={i}>
              <div className="flex flex-wrap items-center gap-2">
                <input type="time" step="1800" aria-label={`${label} ${i + 1} start`} className="input h-10 w-32" value={a} onChange={(e) => update(i, 0, e.target.value)} aria-invalid={err ? true : undefined} />
                <span className="text-muted">–</span>
                <input type="time" step="1800" aria-label={`${label} ${i + 1} end`} className="input h-10 w-32" value={b} onChange={(e) => update(i, 1, e.target.value)} aria-invalid={err ? true : undefined} />
                <Button size="icon-sm" variant="danger-ghost" onClick={() => onChange(slots.filter((_, j) => j !== i))} aria-label={`Remove ${label} ${i + 1}`} disabled={slots.length <= 1}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {err && <p className="mt-1 text-xs font-medium text-danger">{err}</p>}
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex gap-2">
        <Button size="xs" variant="secondary" onClick={() => onChange([...slots, ''])} disabled={slots.length >= 12}>
          <Plus className="size-3.5" /> Add slot
        </Button>
        <Button size="xs" variant="ghost" onClick={sortSlots} disabled={slots.length < 2}>
          Sort by time
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-muted">Up to 12 non-overlapping slots, each at least 30 minutes. Existing orders keep their booked slot.</p>
    </fieldset>
  );
}

function SettingsForm({ initial, meta, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(initial));
  const [baseline, setBaseline] = useState(() => JSON.stringify(toForm(initial)));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => JSON.stringify(form) !== baseline, [form, baseline]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setNested = (group, patch) => setForm((f) => ({ ...f, [group]: { ...f[group], ...patch } }));
  const text = (name, label, { max, hint, required, className = '' } = {}) => (
    <Field label={label} error={errors[name]} hint={hint} required={required} className={className}>
      <input className="input" value={form[name]} maxLength={max} onChange={(e) => set({ [name]: e.target.value })} />
    </Field>
  );
  const nestedText = (group, key, label, { max, hint, placeholder, className = '', upper } = {}) => (
    <Field label={label} error={errors[`${group}.${key}`]} hint={hint} className={className}>
      <input
        className={`input ${upper ? 'uppercase' : ''}`}
        value={form[group][key]}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => setNested(group, { [key]: upper ? e.target.value.toUpperCase() : e.target.value })}
      />
    </Field>
  );

  const save = async (e) => {
    e.preventDefault();
    const errs = validate(form);
    setErrors(errs);
    if (Object.keys(errs).length) {
      const sections = [...new Set(Object.keys(errs).map(SECTION_OF))];
      toast.error(`Please fix the highlighted fields in: ${sections.join(', ')}.`, { title: 'Settings not saved' });
      return;
    }
    setSaving(true);
    try {
      const res = await adminApi.putSettings(toBody(form));
      const next = toForm(res.data.settings);
      setForm(next);
      setBaseline(JSON.stringify(next));
      toast.success(res.message || 'Store settings saved');
      onSaved(res.data);
    } catch (err) {
      const fe = fieldErrors(err); // dotted paths, e.g. "deliverySlots.1", "announcement.text"
      if (fe.taxRate === undefined && fe.taxPercent) fe.taxRate = fe.taxPercent;
      setErrors(fe);
      const keys = Object.keys(fe);
      toast.error(keys.length ? `${err.message} — check: ${[...new Set(keys.map(SECTION_OF))].join(', ')}.` : err);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = (st) =>
    set({
      customerCancellableStatuses: form.customerCancellableStatuses.includes(st)
        ? form.customerCancellableStatuses.filter((x) => x !== st)
        : CANCELLABLE_STATUS_OPTIONS.filter((x) => x === st || form.customerCancellableStatuses.includes(x)),
    });

  return (
    <form onSubmit={save} noValidate className="space-y-6 pb-24">
      <nav aria-label="Settings sections" className="flex flex-wrap gap-2 text-sm">
        {[
          ['delivery', 'Delivery & pricing'],
          ['scheduling', 'Scheduling & slots'],
          ['store', 'Store info & contact'],
          ['announcements', 'Announcements'],
          ['operations', 'Operations'],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-full border border-line bg-white px-3 py-1.5 font-medium hover:border-terracotta/50">
            {label}
          </a>
        ))}
      </nav>

      <Section id="delivery" icon={Truck} title="Delivery & pricing" description="Fees and VAT apply to new carts and orders only — placed orders keep their price snapshot.">
        <div className="space-y-3">
          <Toggle label="Local delivery enabled" checked={form.deliveryEnabled} onChange={(v) => set({ deliveryEnabled: v })} />
          <Toggle label="Pickup enabled" checked={form.pickupEnabled} onChange={(v) => set({ pickupEnabled: v })} />
          {errors.pickupEnabled && <p className="text-xs font-medium text-danger">{errors.pickupEnabled}</p>}
          {errors.deliveryEnabled && <p className="text-xs font-medium text-danger">{errors.deliveryEnabled}</p>}
        </div>
        <div className="space-y-3">
          {form.stripeAvailable ? (
            <Toggle label="Card payments (Stripe) enabled" checked={form.stripeEnabled} onChange={(v) => set({ stripeEnabled: v })} />
          ) : (
            <p className="text-xs text-muted">Add STRIPE_SECRET_KEY to turn on card payments</p>
          )}
          {form.esewaAvailable && <Toggle label="eSewa payments enabled" checked={form.esewaEnabled} onChange={(v) => set({ esewaEnabled: v })} />}
          <Toggle label="Khalti payments enabled" checked={form.khaltiEnabled} onChange={(v) => set({ khaltiEnabled: v })} />
          <Toggle label="Cash on delivery / pay at pickup enabled" checked={form.codEnabled} onChange={(v) => set({ codEnabled: v })} />
          {errors.codEnabled && <p className="text-xs font-medium text-danger">{errors.codEnabled}</p>}
          {errors.esewaEnabled && <p className="text-xs font-medium text-danger">{errors.esewaEnabled}</p>}
          {errors.stripeEnabled && <p className="text-xs font-medium text-danger">{errors.stripeEnabled}</p>}
          {errors.khaltiEnabled && <p className="text-xs font-medium text-danger">{errors.khaltiEnabled}</p>}
        </div>
        <NumberField label="Delivery fee" name="deliveryFee" suffix="NPR" form={form} set={set} errors={errors} />
        <NumberField label="Delivery minimum order" name="minDeliveryOrder" suffix="NPR" form={form} set={set} errors={errors} hint="Measured on items after discounts (taxable amount)." />
        <div className="space-y-2">
          <Toggle label="Offer free delivery over a threshold" checked={form.freeDeliveryOn} onChange={(v) => set({ freeDeliveryOn: v })} />
          <NumberField
            label="Free-delivery threshold"
            name="freeDeliveryThreshold"
            suffix="NPR"
            form={form}
            set={set}
            errors={errors}
            disabled={!form.freeDeliveryOn}
            hint="Compared with subtotal − discount (taxable amount)."
          />
        </div>
        <div className="space-y-2">
          <Field label="VAT rate" error={errors.taxRate} hint="Entered as a percentage, e.g. 13.">
            <div className="relative">
              <input className="input pr-10" inputMode="decimal" value={form.taxPercent} onChange={(e) => set({ taxPercent: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })} />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">%</span>
            </div>
          </Field>
          <Toggle label="Catalogue prices already include VAT" checked={form.pricesIncludeTax} onChange={(v) => set({ pricesIncludeTax: v })} />
        </div>
        <Field label="Serviceable cities" error={errors.serviceableCities} hint="Press Enter after each city. Saved addresses in removed cities are kept but can’t be used for delivery." className="sm:col-span-2">
          <TagInput value={form.serviceableCities} onChange={(serviceableCities) => set({ serviceableCities })} max={20} maxLength={40} placeholder="Add a city and press Enter" />
        </Field>
      </Section>

      <Section id="scheduling" icon={CalendarClock} title="Scheduling & slots">
        <NumberField label="Minimum prep time" name="minPrepHours" suffix="hours" form={form} set={set} errors={errors} hint="Floor for every order’s lead time." />
        <NumberField label="Default lead time for new products" name="defaultLeadTimeHours" suffix="hours" form={form} set={set} errors={errors} hint="Prefills the product form; each product keeps its own value." />
        <NumberField label="Booking window" name="bookingWindowDays" suffix="days" form={form} set={set} errors={errors} hint="How far ahead customers can book." />
        <NumberField label="Orders per slot" name="slotCapacity" form={form} set={set} errors={errors} hint="Per date, per fulfilment type." />
        <SlotEditor label="Delivery slots" name="deliverySlots" slots={form.deliverySlots} onChange={(deliverySlots) => set({ deliverySlots })} errors={errors} />
        <SlotEditor label="Pickup slots" name="pickupSlots" slots={form.pickupSlots} onChange={(pickupSlots) => set({ pickupSlots })} errors={errors} />
      </Section>

      <Section id="store" icon={Store} title="Store info & contact" description="Empty contact fields are hidden on the storefront.">
        {text('storeName', 'Store name', { max: 60, required: true })}
        {text('storeHoursText', 'Store hours', { max: 120, hint: 'Shown in the footer and at checkout.' })}
        {text('pickupAddress', 'Pickup address', { max: 200, required: true, className: 'sm:col-span-2', hint: 'New pickup orders snapshot this address.' })}
        {nestedText('contact', 'phone', 'Phone', { max: 20, placeholder: '+977 1 5555555' })}
        {nestedText('contact', 'whatsapp', 'WhatsApp number', { max: 20, placeholder: '+9779800000000' })}
        {nestedText('contact', 'email', 'Email', { max: 254, className: 'sm:col-span-2' })}
        {nestedText('social', 'instagram', 'Instagram URL', { max: 300, placeholder: 'https://instagram.com/…' })}
        {nestedText('social', 'facebook', 'Facebook URL', { max: 300, placeholder: 'https://facebook.com/…' })}
        {nestedText('social', 'tiktok', 'TikTok URL', { max: 300, placeholder: 'https://tiktok.com/@…' })}
      </Section>

      <Section id="announcements" icon={Megaphone} title="Announcements">
        <div className="space-y-4 sm:col-span-2">
          <h3 className="font-sans text-sm font-semibold tracking-wide text-muted uppercase">Announcement bar</h3>
          <Toggle label="Show the announcement bar" checked={form.announcement.enabled} onChange={(v) => setNested('announcement', { enabled: v })} />
        </div>
        {nestedText('announcement', 'text', 'Text', { max: 160, className: 'sm:col-span-2' })}
        {nestedText('announcement', 'linkUrl', 'Link URL (optional)', { max: 300, placeholder: '/shop?category=… or https://…' })}
        {nestedText('announcement', 'linkLabel', 'Link text', { max: 40, placeholder: 'Shop now' })}
        <div className="space-y-4 border-t border-line pt-5 sm:col-span-2">
          <h3 className="font-sans text-sm font-semibold tracking-wide text-muted uppercase">Home seasonal banner</h3>
          <Toggle label="Show the seasonal banner on Home" checked={form.seasonalBanner.enabled} onChange={(v) => setNested('seasonalBanner', { enabled: v })} />
        </div>
        {nestedText('seasonalBanner', 'eyebrow', 'Eyebrow', { max: 40 })}
        {nestedText('seasonalBanner', 'title', 'Title', { max: 80 })}
        <Field label="Body" error={errors['seasonalBanner.body']} className="sm:col-span-2">
          <textarea className="input min-h-20" maxLength={300} value={form.seasonalBanner.body} onChange={(e) => setNested('seasonalBanner', { body: e.target.value })} />
        </Field>
        {nestedText('seasonalBanner', 'couponCode', 'Promo code chip (optional)', { max: 20, upper: true, hint: 'Leave empty to hide the code.' })}
        {nestedText('seasonalBanner', 'ctaLabel', 'Button label', { max: 30 })}
        {nestedText('seasonalBanner', 'ctaUrl', 'Button link', { max: 300, className: 'sm:col-span-2', placeholder: '/shop?category=seasonal-specials' })}
      </Section>

      <Section id="operations" icon={Wrench} title="Operations">
        <NumberField label="Low-stock alert threshold" name="lowStockThreshold" form={form} set={set} errors={errors} hint="Products at or below this stock show as low stock." />
        <NumberField label="Max inscription length" name="inscriptionMaxLength" suffix="chars" form={form} set={set} errors={errors} />
        <NumberField label="Online payment window" name="onlinePaymentWindowMinutes" suffix="minutes" form={form} set={set} errors={errors} hint="Unpaid online orders are cancelled after this." />
        <fieldset>
          <legend className="label">Customers can cancel online while</legend>
          <div className="flex flex-wrap gap-3">
            {CANCELLABLE_STATUS_OPTIONS.map((st) => (
              <label key={st} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-terracotta" checked={form.customerCancellableStatuses.includes(st)} onChange={() => toggleStatus(st)} />
                {st}
              </label>
            ))}
          </div>
          {errors.customerCancellableStatuses ? (
            <p className="mt-1.5 text-xs font-medium text-danger">{errors.customerCancellableStatuses}</p>
          ) : (
            <p className="mt-1.5 text-xs text-muted">{form.customerCancellableStatuses.length ? 'Applies to existing orders too.' : 'None selected: customers can’t cancel online.'}</p>
          )}
        </fieldset>
      </Section>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-4 py-3 shadow-lift backdrop-blur">
        <p className="text-xs text-muted">
          {Object.keys(errors).length ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-danger">
              <AlertTriangle className="size-4" aria-hidden /> {Object.keys(errors).length} field(s) need attention
            </span>
          ) : dirty ? (
            'You have unsaved changes.'
          ) : (
            <>Last saved {meta.updatedAt ? formatDateTime(meta.updatedAt) : '—'}{meta.updatedBy?.name ? ` by ${meta.updatedBy.name}` : ''}.</>
          )}
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setForm(JSON.parse(baseline));
              setErrors({});
            }}
          >
            Discard
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty}>
            <Save className="size-4" /> Save settings
          </Button>
        </div>
      </div>
    </form>
  );
}

/** /admin/settings — SPEC §14 / §17.2, contract §13.13–13.14. */
export default function StoreSettings() {
  const { data, loading, error, reload, setData } = useApi(() => adminApi.getSettings(), []);
  const { afterAdminSave } = useSettings();

  return (
    <div>
      <AdminPageHeader title="Store settings" description="Business rules and storefront copy. Changes apply immediately to new carts and orders." />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingBlock lines={8} />
      ) : (
        <SettingsForm
          key={data.settings.updatedAt || 'initial'}
          initial={data.settings}
          meta={data.settings}
          onSaved={(next) => {
            setData(next);
            afterAdminSave(); // refresh the public SettingsContext so the storefront updates right away
          }}
        />
      )}
    </div>
  );
}
