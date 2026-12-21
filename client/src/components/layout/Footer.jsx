import { Link } from 'react-router-dom';
import { Clock, Mail, MapPin, MessageCircle, Phone, Truck } from 'lucide-react';
import Logo from './Logo';
import Skeleton from '../ui/Skeleton';
import { useSettings } from '../../context/SettingsContext';
import { listLabel, percentLabel, whatsappHref } from '../../utils/settings';

const SOCIAL = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'tiktok', label: 'TikTok' },
];

function VisitUs() {
  const { settings, loading } = useSettings();
  if (loading) {
    return (
      <div className="space-y-3" aria-hidden>
        <Skeleton className="h-4 w-48 opacity-20" />
        <Skeleton className="h-4 w-40 opacity-20" />
        <Skeleton className="h-4 w-44 opacity-20" />
      </div>
    );
  }
  if (!settings) return null; // settings failed → contact block simply doesn't render (SPEC §17.2)
  const { contact = {}, social = {} } = settings;
  const wa = whatsappHref(contact.whatsapp);
  const li = 'flex gap-2.5';
  const icon = 'mt-0.5 size-4 shrink-0 text-terracotta';
  const socials = SOCIAL.filter((s) => social[s.key]);
  return (
    <>
      <ul className="space-y-3 text-sm">
        {settings.pickupEnabled && settings.pickupAddress && (
          <li className={li}><MapPin className={icon} aria-hidden />{settings.pickupAddress}</li>
        )}
        {settings.storeHoursText && <li className={li}><Clock className={icon} aria-hidden />{settings.storeHoursText}</li>}
        {settings.deliveryEnabled && settings.serviceableCities?.length > 0 && (
          <li className={li}><Truck className={icon} aria-hidden />Delivery across {listLabel(settings.serviceableCities)}</li>
        )}
        {contact.phone && (
          <li className={li}><Phone className={icon} aria-hidden /><a className="hover:text-white" href={`tel:${contact.phone.replace(/[\s-]/g, '')}`}>{contact.phone}</a></li>
        )}
        {contact.email && (
          <li className={li}><Mail className={icon} aria-hidden /><a className="break-all hover:text-white" href={`mailto:${contact.email}`}>{contact.email}</a></li>
        )}
        {wa && (
          <li className={li}><MessageCircle className={icon} aria-hidden /><a className="hover:text-white" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp us</a></li>
        )}
      </ul>
      {socials.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2 text-xs">
          {socials.map((s) => (
            <li key={s.key}>
              <a href={social[s.key]} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full border border-cream/20 px-3 py-1 hover:border-cream/50 hover:text-white">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function Footer() {
  const { settings } = useSettings();
  const storeName = settings?.storeName || '';
  const payments = settings
    ? [
        [settings.esewaEnabled && 'eSewa', settings.khaltiEnabled && 'Khalti'].filter(Boolean).length && `Pay online with ${[settings.esewaEnabled && 'eSewa', settings.khaltiEnabled && 'Khalti'].filter(Boolean).join(' or ')}`,
        settings.codEnabled && 'Cash on delivery available',
      ].filter(Boolean).join(' · ')
    : '';
  return (
    <footer className="no-print mt-24 bg-ink text-cream/80">
      <div className="container-page grid gap-10 py-14 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-4">
          <Logo light />
          <p className="max-w-xs text-sm leading-relaxed text-cream/70">
            Small-batch cakes, laminated pastries and slow-fermented breads, baked every morning in Lalitpur.
          </p>
        </div>
        <div>
          <h2 className="mb-4 font-display text-lg text-cream">Shop</h2>
          <ul className="space-y-2.5 text-sm">
            <li><Link className="hover:text-white" to="/shop?category=custom-cakes">Custom cakes</Link></li>
            <li><Link className="hover:text-white" to="/shop?category=pastries">Pastries</Link></li>
            <li><Link className="hover:text-white" to="/shop?category=artisan-breads">Artisan breads</Link></li>
            <li><Link className="hover:text-white" to="/shop?category=cookies">Cookies</Link></li>
            <li><Link className="hover:text-white" to="/shop?category=seasonal-specials">Seasonal specials</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="mb-4 font-display text-lg text-cream">Your account</h2>
          <ul className="space-y-2.5 text-sm">
            <li><Link className="hover:text-white" to="/account/orders">Track an order</Link></li>
            <li><Link className="hover:text-white" to="/account/wishlist">Wishlist</Link></li>
            <li><Link className="hover:text-white" to="/cart">Cart</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="mb-4 font-display text-lg text-cream">Visit us</h2>
          <VisitUs />
        </div>
      </div>
      <div className="border-t border-cream/10">
        <div className="container-page flex flex-col gap-2 py-5 text-xs text-cream/60 sm:flex-row sm:justify-between">
          <p>
            © {new Date().getFullYear()} {storeName}
            {settings ? `. All prices in NPR, ${settings.pricesIncludeTax ? 'incl.' : 'excl.'} ${percentLabel(settings.taxRate)} VAT.` : ''}
          </p>
          {payments && <p>{payments}</p>}
        </div>
      </div>
    </footer>
  );
}
