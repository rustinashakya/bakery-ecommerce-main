import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronRight, Clock, PackageCheck, AlertTriangle, PackageX, ShoppingBag, CakeSlice, Info, Croissant } from 'lucide-react';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import QuantityStepper from '../../components/ui/QuantityStepper';
import StarRating from '../../components/ui/StarRating';
import Skeleton from '../../components/ui/Skeleton';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Field from '../../components/ui/Field';
import WishlistButton from '../../components/product/WishlistButton';
import DietaryBadges from '../../components/product/DietaryBadges';
import ProductGrid from '../../components/product/ProductGrid';
import Reviews from '../../components/product/Reviews';
import useApi from '../../hooks/useApi';
import { productsApi } from '../../api/services';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { formatNPR, leadTimeLabel, stockLabel } from '../../utils/format';
import { useSettings } from '../../context/SettingsContext';
import { normalizeInscription } from '../../utils/guestCart';
import { percentLabel } from '../../utils/settings';

function OptionPills({ label, options, value, onChange, error }) {
  if (!options?.length) return null;
  return (
    <fieldset>
      <legend className="label">
        {label} <span className="text-terracotta-deep">*</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o} className="cursor-pointer">
            <input type="radio" name={label} value={o} checked={value === o} onChange={() => onChange(o)} className="peer sr-only" />
            <span className="inline-flex h-10 items-center rounded-xl border border-line bg-white px-4 text-sm font-medium transition peer-checked:border-ink peer-checked:bg-ink peer-checked:text-cream peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta hover:border-ink/40">
              {o}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="mt-1.5 text-xs font-medium text-danger">{error}</p>}
    </fieldset>
  );
}

function Gallery({ images, name }) {
  const [active, setActive] = useState(0);
  const list = images?.length ? images : [];
  const current = list[Math.min(active, list.length - 1)];
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row lg:sticky lg:top-28">
      {list.length > 1 && (
        <div className="flex gap-2 overflow-x-auto sm:flex-col" role="tablist" aria-label="Product images">
          {list.map((img, i) => (
            <button
              key={img._id || img.url}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={`Show image ${i + 1}`}
              onClick={() => setActive(i)}
              className={`size-20 shrink-0 overflow-hidden rounded-xl border-2 transition ${i === active ? 'border-terracotta' : 'border-transparent opacity-70 hover:opacity-100'}`}
            >
              <img src={img.url} alt="" className="size-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <div className="group relative aspect-square flex-1 overflow-hidden rounded-3xl bg-cream-dark">
        {current ? (
          <img src={current.url} alt={current.alt || name} className="size-full object-cover transition duration-700 group-hover:scale-105" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted">
            <Croissant className="size-16" aria-hidden />
          </div>
        )}
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="container-page grid gap-10 py-10 lg:grid-cols-2">
      <Skeleton className="aspect-square rounded-3xl" />
      <div className="space-y-4">
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

function PurchasePanel({ product }) {
  const { addItem, busy } = useCart();
  const toast = useToast();
  const { settings, limits } = useSettings();
  const inscriptionMax = settings?.inscriptionMaxLength ?? null;
  const [variantId, setVariantId] = useState(product.variants?.[0]?._id);
  const [flavor, setFlavor] = useState('');
  const [sponge, setSponge] = useState('');
  const [frosting, setFrosting] = useState('');
  const [inscription, setInscription] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [errors, setErrors] = useState({});

  const variant = product.variants?.find((v) => v._id === variantId) || product.variants?.[0];
  const stock = stockLabel(product.stock, product.isLowStock);
  const soldOut = product.stock <= 0 || !product.inStock;
  // Until settings load the stepper stays at 1 (no hardcoded per-line cap).
  const maxQty = Math.max(1, Math.min(limits?.maxLineQty ?? 1, product.stock));
  const insc = normalizeInscription(inscription); // SPEC §17.5 — same normalization as the server
  const tooLong = inscriptionMax !== null && insc.length > inscriptionMax;

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (product.flavors?.length && !flavor) errs.flavor = 'Choose a flavour';
    if (product.sponges?.length && !sponge) errs.sponge = 'Choose a sponge';
    if (product.frostings?.length && !frosting) errs.frosting = 'Choose a frosting';
    if (/[<>]/.test(insc)) errs.inscription = 'Inscriptions can’t contain < or >';
    if (tooLong) errs.inscription = `Keep it to ${inscriptionMax} characters`;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const line = { productId: product._id, variantId: variant._id, quantity };
    if (flavor) line.flavor = flavor;
    if (sponge) line.sponge = sponge;
    if (frosting) line.frosting = frosting;
    if (product.allowsInscription && insc) line.inscription = insc;
    try {
      await addItem(line, product);
      toast.success(`${product.name} added to your bag`);
    } catch (err) {
      if (err.code === 'INVALID_OPTION') {
        const f = err.details?.[0]?.field;
        if (f) setErrors({ [f]: err.details[0].message || 'Invalid choice' });
      }
      toast.error(err);
    }
  };

  const StockIcon = soldOut ? PackageX : stock.tone === 'warning' ? AlertTriangle : PackageCheck;

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={product.leadTimeHours > 0 ? 'honey' : 'sage'} icon={Clock}>
          {leadTimeLabel(product.leadTimeHours, settings?.minPrepHours)}
        </Badge>
        <Badge tone={stock.tone === 'danger' ? 'danger' : stock.tone === 'warning' ? 'honey' : 'sage'} icon={StockIcon}>
          {stock.text}
        </Badge>
      </div>

      {product.variants?.length > 0 && (
        <fieldset>
          <legend className="label">Size</legend>
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => (
              <label key={v._id} className="cursor-pointer">
                <input type="radio" name="variant" aria-label={`${v.label}, ${formatNPR(v.price)}`} value={v._id} checked={variant?._id === v._id} onChange={() => setVariantId(v._id)} className="peer sr-only" />
                <span className="flex min-w-20 flex-col items-center rounded-2xl border border-line bg-white px-4 py-2.5 transition peer-checked:border-terracotta peer-checked:bg-terracotta-light peer-checked:ring-1 peer-checked:ring-terracotta peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta hover:border-terracotta/50">
                  <span className="text-sm font-semibold">{v.label}</span>
                  <span className="text-xs text-muted">{formatNPR(v.price)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <OptionPills label="Flavour" options={product.flavors} value={flavor} onChange={setFlavor} error={errors.flavor} />
      <OptionPills label="Sponge" options={product.sponges} value={sponge} onChange={setSponge} error={errors.sponge} />
      <OptionPills label="Frosting" options={product.frostings} value={frosting} onChange={setFrosting} error={errors.frosting} />

      {product.allowsInscription && (
        <Field
          label="Cake inscription (optional, free)"
          error={errors.inscription}
          hint="Piped in chocolate on top of your cake. Letters, numbers, emoji and basic punctuation."
          labelAside={
            inscriptionMax !== null && (
              <span className={`text-xs tabular-nums ${tooLong ? 'text-danger' : 'text-muted'}`} aria-live="polite">
                {insc.length}/{inscriptionMax}
              </span>
            )
          }
        >
          <input className="input" value={inscription} maxLength={inscriptionMax !== null ? inscriptionMax + 10 : undefined} disabled={!settings} onChange={(e) => setInscription(e.target.value)} placeholder="Happy Birthday Aama!" />
        </Field>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <QuantityStepper value={quantity} onChange={setQuantity} max={maxQty} disabled={soldOut} />
        <Button type="submit" size="lg" className="flex-1" disabled={soldOut || !variant} loading={busy}>
          <ShoppingBag className="size-5" />
          {soldOut ? 'Sold out today' : `Add to bag · ${formatNPR((variant?.price || 0) * quantity)}`}
        </Button>
        <WishlistButton productId={product._id} productName={product.name} size="lg" className="border-line" />
      </div>
      <p className="flex items-start gap-2 text-xs text-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {settings ? `Prices ${settings.pricesIncludeTax ? 'include' : 'exclude'} ${percentLabel(settings.taxRate)} VAT. ` : ''}Final totals are confirmed at checkout.
      </p>
    </form>
  );
}

export default function ProductDetail() {
  const { slug } = useParams();
  const { data, loading, error, reload } = useApi(() => productsApi.get(slug), [slug], { refetchOnFocus: true });

  if (loading) return <DetailSkeleton />;
  if (error?.code === 'PRODUCT_NOT_FOUND' || error?.status === 404) {
    return (
      <div className="container-page">
        <EmptyState icon={CakeSlice} title="This bake has left the counter" description="It may be out of season or no longer on our menu." action={<Button to="/shop">Browse the bakery</Button>} />
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} className="container-page" />;

  const { product, related = [] } = data;
  const variantPrice = product.variants?.length > 1 ? `from ${formatNPR(product.minPrice)}` : formatNPR(product.minPrice);

  return (
    <div className="container-page py-8">
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1 text-sm text-muted">
        <Link to="/shop" className="hover:text-ink">
          Shop
        </Link>
        <ChevronRight className="size-4" aria-hidden />
        {product.category && (
          <>
            <Link to={`/shop?category=${product.category.slug}`} className="hover:text-ink">
              {product.category.name}
            </Link>
            <ChevronRight className="size-4" aria-hidden />
          </>
        )}
        <span className="truncate text-ink" aria-current="page">
          {product.name}
        </span>
      </nav>

      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-14">
        <Gallery images={product.images} name={product.name} />
        <div>
          <p className="eyebrow">{product.category?.name}</p>
          <h1 className="mt-2 text-4xl leading-tight font-semibold sm:text-5xl">{product.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {product.ratingCount > 0 ? (
              <a href="#reviews" className="inline-flex items-center gap-2 text-sm hover:underline">
                <StarRating value={product.ratingAverage} /> {product.ratingAverage.toFixed(1)} · {product.ratingCount} reviews
              </a>
            ) : (
              <span className="text-sm text-muted">No reviews yet</span>
            )}
          </div>
          <p className="mt-4 font-display text-3xl font-semibold text-terracotta-deep">{variantPrice}</p>
          <DietaryBadges tags={product.dietaryTags} className="mt-4" />
          <p className="mt-5 leading-relaxed whitespace-pre-line text-ink-soft">{product.description}</p>

          <div className="mt-8">
            <PurchasePanel key={product._id} product={product} />
          </div>

          <dl className="mt-8 grid gap-4 rounded-2xl border border-line bg-white p-5 text-sm sm:grid-cols-2">
            {product.ingredients?.length > 0 && (
              <div className="sm:col-span-2">
                <dt className="font-semibold">Ingredients</dt>
                <dd className="mt-1 text-ink-soft">{product.ingredients.join(', ')}</dd>
              </div>
            )}
            <div>
              <dt className="font-semibold">Allergens</dt>
              <dd className="mt-1 text-ink-soft">{product.allergens?.length ? `Contains ${product.allergens.join(', ')}` : 'No major allergens declared'}</dd>
            </div>
            <div>
              <dt className="font-semibold">Best enjoyed within</dt>
              <dd className="mt-1 text-ink-soft">{product.shelfLifeDays > 0 ? `${product.shelfLifeDays} day${product.shelfLifeDays > 1 ? 's' : ''}` : 'The day it’s baked'}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div id="reviews" className="mt-20 scroll-mt-28 border-t border-line pt-14">
        <Reviews product={product} />
      </div>

      {related.length > 0 && (
        <section className="mt-20 border-t border-line pt-14" aria-labelledby="related">
          <h2 id="related" className="mb-8 text-3xl font-semibold">
            You may also love
          </h2>
          <ProductGrid products={related} className="grid-cols-2 lg:grid-cols-4" />
        </section>
      )}
    </div>
  );
}
