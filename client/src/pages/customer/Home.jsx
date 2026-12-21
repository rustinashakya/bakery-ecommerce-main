import { Link } from 'react-router-dom';
import { ArrowRight, Leaf, Egg, WheatOff, CandyOff, Truck, Clock, PenLine, Quote, Sparkles } from 'lucide-react';
import Button from '../../components/ui/Button';
import ProductGrid from '../../components/product/ProductGrid';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import StarRating from '../../components/ui/StarRating';
import useApi from '../../hooks/useApi';
import { categoriesApi, productsApi } from '../../api/services';
import { formatNPR } from '../../utils/format';
import { useSettings } from '../../context/SettingsContext';
import { settingsLink, slotSpanLabel } from '../../utils/settings';

const HERO_IMG = 'https://images.unsplash.com/photo-1549931319-a545dcf3bc73?w=1400&q=80';
const HERO_IMG_2 = 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800&q=80';
const SEASONAL_IMG = 'https://images.unsplash.com/photo-1607920591413-4ec007e70023?w=1200&q=80';

const DIETARY = [
  { tag: 'Eggless', icon: Egg, copy: 'Rich sponges and buttery bakes — without a single egg.' },
  { tag: 'Vegan', icon: Leaf, copy: 'Plant-based loaves and treats, no dairy, no compromise.' },
  { tag: 'Gluten-Free', icon: WheatOff, copy: 'Flourless cakes and almond bakes for sensitive tummies.' },
  { tag: 'Sugar-Free', icon: CandyOff, copy: 'Naturally sweetened goodies for mindful indulgence.' },
];

const TESTIMONIALS = [
  { name: 'Prakriti M.', area: 'Sanepa', quote: 'The chocolate truffle cake for my mother’s birthday was perfect — and the inscription was piped beautifully.', rating: 5 },
  { name: 'Aashish K.', area: 'Baneshwor', quote: 'Their sourdough has ruined every other bread for me. Delivered warm before 8 AM on a Saturday.', rating: 5 },
  { name: 'Riya S.', area: 'Bhaktapur', quote: 'Finally an eggless cake that doesn’t taste eggless. Paying with Khalti took seconds.', rating: 5 },
];

function SectionHeading({ eyebrow, title, action }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="mt-2 text-3xl font-semibold sm:text-4xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function DeliveryFact({ settings }) {
  if (!settings.deliveryEnabled) return 'Pickup only';
  if (settings.freeDeliveryThreshold === null || settings.freeDeliveryThreshold === undefined) return `${formatNPR(settings.deliveryFee)} flat`;
  if (settings.freeDeliveryThreshold === 0 || settings.deliveryFee === 0) return 'Always free';
  return `Free over ${formatNPR(settings.freeDeliveryThreshold)}`;
}

/** Seasonal promo copy comes from settings.seasonalBanner; hidden while loading/failed or when disabled. */
function SeasonalCopy({ banner }) {
  const cta = settingsLink(banner.ctaUrl);
  return (
    <div>
      {banner.eyebrow && (
        <p className="inline-flex items-center gap-2 rounded-full bg-terracotta px-3 py-1 text-xs font-semibold tracking-wide uppercase">
          <Sparkles className="size-3.5" aria-hidden /> {banner.eyebrow}
        </p>
      )}
      <h2 id="seasonal" className="mt-5 text-4xl font-semibold sm:text-5xl">
        {banner.title}
      </h2>
      {(banner.body || banner.couponCode) && (
        <p className="mt-4 max-w-md text-cream/80">
          {banner.body}
          {banner.couponCode && (
            <>
              {banner.body ? ' ' : ''}Use code <strong className="rounded bg-cream/15 px-1.5 py-0.5 font-mono text-cream">{banner.couponCode}</strong> at checkout.
            </>
          )}
        </p>
      )}
      {cta && banner.ctaLabel && (
        <Button
          {...(cta.internal ? { to: cta.href } : { href: cta.href, target: '_blank', rel: 'noopener noreferrer' })}
          variant="accent"
          size="lg"
          className="mt-7"
        >
          {banner.ctaLabel} <ArrowRight className="size-4" />
        </Button>
      )}
    </div>
  );
}

export default function Home() {
  const { settings, loading: settingsLoading } = useSettings();
  const banner = settings?.seasonalBanner;
  const showBanner = !!(banner?.enabled && banner.title);
  const slotSpan = slotSpanLabel(settings);
  const featured = useApi(() => productsApi.list({ featured: 'true', limit: 8 }), []);
  const seasonal = useApi(() => productsApi.list({ seasonal: 'true', limit: 3 }), []);
  const categories = useApi(() => categoriesApi.list(), []);

  return (
    <>
      {/* Editorial hero */}
      <section className="relative overflow-hidden">
        <div className="container-page grid items-center gap-10 py-12 lg:grid-cols-12 lg:gap-8 lg:py-20">
          <div className="lg:col-span-6 xl:col-span-5">
            <p className="eyebrow">Baked at dawn · Lalitpur</p>
            <h1 className="mt-4 text-5xl leading-[1.02] font-semibold sm:text-6xl xl:text-7xl">
              Slow bread. <span className="text-terracotta italic">Honest</span> butter. Cakes that{' '}
              <span className="relative whitespace-nowrap">
                remember
                <svg className="absolute -bottom-2 left-0 w-full text-terracotta/60" viewBox="0 0 200 12" fill="none" aria-hidden>
                  <path d="M2 9c40-6 110-8 196-2" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
              </span>{' '}
              your name.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-soft">
              Hand-shaped sourdough, laminated croissants and made-to-order celebration cakes — delivered across the Kathmandu Valley or ready for pickup.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button to="/shop" size="lg">
                Shop today’s bakes <ArrowRight className="size-4" />
              </Button>
              <Button to="/shop?category=custom-cakes" size="lg" variant="secondary">
                Order a custom cake
              </Button>
            </div>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-line pt-6 text-sm">
              <div>
                <dt className="flex items-center gap-1.5 text-muted"><Truck className="size-4" aria-hidden />Delivery</dt>
                <dd className="mt-1 font-semibold">{settings ? <DeliveryFact settings={settings} /> : settingsLoading ? <Skeleton className="h-5 w-24" /> : '—'}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-muted"><Clock className="size-4" aria-hidden />Slots</dt>
                <dd className="mt-1 font-semibold">{slotSpan || (settingsLoading ? <Skeleton className="h-5 w-24" /> : '—')}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-muted"><PenLine className="size-4" aria-hidden />Inscriptions</dt>
                <dd className="mt-1 font-semibold">Always free</dd>
              </div>
            </dl>
          </div>
          <div className="relative lg:col-span-6 xl:col-span-7">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] bg-cream-dark shadow-lift lg:aspect-[5/4]">
              <img src={HERO_IMG} alt="Freshly baked sourdough loaf" className="size-full object-cover" fetchPriority="high" />
              <div className="absolute inset-0 bg-gradient-to-t from-ink/30 via-transparent" aria-hidden />
            </div>
            <div className="absolute -bottom-6 -left-2 hidden w-56 rotate-[-3deg] overflow-hidden rounded-3xl border-4 border-cream bg-white shadow-lift sm:block lg:-left-10">
              <img src={HERO_IMG_2} alt="Slice of Belgian chocolate truffle cake" className="aspect-square w-full object-cover" loading="lazy" />
              <p className="px-4 py-3 font-display text-sm italic">Belgian chocolate truffle — our most-gifted cake</p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured bakes */}
      <section className="container-page py-14" aria-labelledby="featured">
        <SectionHeading
          eyebrow="Out of the oven"
          title={<span id="featured">Featured bakes</span>}
          action={
            <Link to="/shop" className="inline-flex items-center gap-1.5 text-sm font-semibold text-terracotta-deep hover:gap-2.5">
              View all <ArrowRight className="size-4" />
            </Link>
          }
        />
        {featured.error ? (
          <ErrorState error={featured.error} onRetry={featured.reload} />
        ) : (
          <ProductGrid products={featured.data || []} loading={featured.loading} skeletons={4} />
        )}
        {!featured.loading && !featured.error && !featured.data?.length && <p className="text-center text-muted">Fresh picks are coming out of the oven soon.</p>}
      </section>

      {/* Shop by category */}
      <section className="bg-white/60 py-16" aria-labelledby="categories">
        <div className="container-page">
          <SectionHeading eyebrow="Find your craving" title={<span id="categories">Shop by category</span>} />
          {categories.error ? (
            <ErrorState error={categories.error} onRetry={categories.reload} />
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
              {categories.loading
                ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-2xl" />)
                : (categories.data || []).map((c) => (
                    <Link key={c._id} to={`/shop?category=${c.slug}`} className="group relative aspect-[3/4] overflow-hidden rounded-2xl bg-cream-dark">
                      {c.image?.url && <img src={c.image.url} alt="" loading="lazy" className="size-full object-cover transition duration-700 group-hover:scale-110" />}
                      <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/10 to-transparent" aria-hidden />
                      <div className="absolute inset-x-0 bottom-0 p-4 text-cream">
                        <h3 className="font-display text-xl font-semibold">{c.name}</h3>
                        <p className="mt-0.5 text-xs text-cream/80">{c.productCount} {c.productCount === 1 ? 'bake' : 'bakes'}</p>
                      </div>
                    </Link>
                  ))}
            </div>
          )}
        </div>
      </section>

      {/* Dietary highlights */}
      <section className="container-page py-16" aria-labelledby="dietary">
        <SectionHeading eyebrow="Baked for everyone" title={<span id="dietary">Dietary highlights</span>} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DIETARY.map(({ tag, icon: Icon, copy }) => (
            <Link key={tag} to={`/shop?dietary=${encodeURIComponent(tag)}`} className="group card p-6 transition hover:-translate-y-1 hover:border-sage/40 hover:shadow-soft">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-sage-light text-sage transition group-hover:scale-110">
                <Icon className="size-6" aria-hidden />
              </span>
              <h3 className="mt-5 text-xl font-semibold">{tag}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{copy}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-sage">
                Explore <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Seasonal promo banner (settings.seasonalBanner) */}
      {settingsLoading && (
        <div className="container-page py-6">
          <Skeleton className="h-72 rounded-[2rem]" />
        </div>
      )}
      {showBanner && (
      <section className="container-page py-6" aria-labelledby="seasonal">
        <div className="relative overflow-hidden rounded-[2rem] bg-ink text-cream">
          <img src={SEASONAL_IMG} alt="" className="absolute inset-0 size-full object-cover opacity-35" loading="lazy" />
          <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/85 to-ink/30" aria-hidden />
          <div className="relative grid gap-8 p-8 sm:p-12 lg:grid-cols-2 lg:items-center">
            <SeasonalCopy banner={banner} />
            {seasonal.error ? (
              <div className="rounded-2xl bg-cream/10 p-6 text-center text-sm text-cream/80 ring-1 ring-cream/10" role="alert">
                <p>We couldn’t load seasonal bakes.</p>
                <button type="button" onClick={seasonal.reload} className="mt-3 font-semibold text-cream underline underline-offset-4">
                  Try again
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-3 gap-3">
              {(seasonal.loading ? [0, 1, 2] : (seasonal.data || []).slice(0, 3)).map((p, i) =>
                seasonal.loading ? (
                  <Skeleton key={i} className="aspect-[3/4] rounded-2xl opacity-30" />
                ) : (
                  <Link key={p._id} to={`/products/${p.slug}`} className="group overflow-hidden rounded-2xl bg-cream/10 ring-1 ring-cream/10">
                    <img src={p.primaryImage} alt={p.name} className="aspect-[3/4] w-full object-cover transition duration-700 group-hover:scale-110" loading="lazy" />
                    <p className="truncate px-2.5 py-2 text-xs font-semibold">{p.name}</p>
                  </Link>
                ),
              )}
            </div>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Testimonials */}
      <section className="container-page py-16" aria-labelledby="love">
        <SectionHeading eyebrow="Kind words" title={<span id="love">From our regulars</span>} />
        <div className="grid gap-5 md:grid-cols-3">
          {TESTIMONIALS.map((t) => (
            <figure key={t.name} className="card relative flex flex-col p-7">
              <Quote className="size-8 text-terracotta/30" aria-hidden />
              <StarRating value={t.rating} className="mt-3" />
              <blockquote className="mt-3 flex-1 font-display text-lg leading-relaxed italic">“{t.quote}”</blockquote>
              <figcaption className="mt-5 text-sm">
                <span className="font-semibold">{t.name}</span> <span className="text-muted">· {t.area}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </>
  );
}
