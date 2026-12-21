import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Heart, Menu, ShoppingBag, User, LogOut, Package, LayoutDashboard, MapPin, Search } from 'lucide-react';
import Logo from './Logo';
import SearchBox from './SearchBox';
import SlideOverDrawer from '../ui/SlideOverDrawer';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { initials } from '../../utils/format';

const NAV = [
  { to: '/shop', label: 'Shop all' },
  { to: '/shop?category=custom-cakes', label: 'Cakes' },
  { to: '/shop?category=pastries', label: 'Pastries' },
  { to: '/shop?category=artisan-breads', label: 'Breads' },
  { to: '/shop?category=cookies', label: 'Cookies' },
];

function AccountMenu() {
  const { user, isAdmin, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, []);

  const doLogout = async () => {
    setOpen(false);
    await logout().catch(() => {});
    toast.success('You have been signed out. See you soon!');
    navigate('/');
  };

  const item = 'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-soft hover:bg-cream hover:text-ink';
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex size-10 items-center justify-center rounded-full bg-ink text-sm font-semibold text-cream ring-2 ring-white transition hover:ring-terracotta/40"
        aria-label="Account menu"
      >
        {initials(user.name)}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-60 animate-pop-in rounded-2xl border border-line bg-white p-2 shadow-lift">
          <div className="border-b border-line px-3 pt-1 pb-2.5">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <div className="py-1.5" onClick={() => setOpen(false)}>
            {isAdmin && (
              <Link role="menuitem" to="/admin" className={item}>
                <LayoutDashboard className="size-4" /> Admin dashboard
              </Link>
            )}
            <Link role="menuitem" to="/account/orders" className={item}>
              <Package className="size-4" /> My orders
            </Link>
            <Link role="menuitem" to="/account/wishlist" className={item}>
              <Heart className="size-4" /> Wishlist
            </Link>
            <Link role="menuitem" to="/account/addresses" className={item}>
              <MapPin className="size-4" /> Addresses
            </Link>
            <Link role="menuitem" to="/account/profile" className={item}>
              <User className="size-4" /> Profile
            </Link>
          </div>
          <button role="menuitem" type="button" onClick={doLogout} className={`${item} w-full border-t border-line pt-2.5`}>
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const { user, status } = useAuth();
  const { itemCount, openDrawer } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const navCls = ({ isActive }) =>
    `whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${isActive ? 'text-terracotta-deep' : 'text-ink-soft hover:text-ink'}`;

  return (
    <header className="no-print sticky top-0 z-40 border-b border-line/70 bg-cream/75 backdrop-blur-md supports-[backdrop-filter]:bg-cream/65">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="container-page flex h-16 items-center gap-3 lg:h-[72px]">
        <button type="button" className="-ml-2 rounded-lg p-2 text-ink xl:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
          <Menu className="size-6" />
        </button>
        <Logo />
        <nav aria-label="Primary" className="ml-6 hidden items-center gap-1 xl:flex">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end className={navCls}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <SearchBox className="hidden w-64 md:block xl:w-80" />
          <button type="button" className="rounded-full p-2.5 text-ink-soft hover:bg-white md:hidden" onClick={() => setSearchOpen((s) => !s)} aria-label="Search" aria-expanded={searchOpen}>
            <Search className="size-5" />
          </button>
          {user && (
            <Link to="/account/wishlist" className="hidden rounded-full p-2.5 text-ink-soft hover:bg-white sm:inline-flex" aria-label="Wishlist">
              <Heart className="size-5" />
            </Link>
          )}
          <button type="button" onClick={openDrawer} className="relative rounded-full p-2.5 text-ink hover:bg-white" aria-label={`Open cart, ${itemCount} item${itemCount === 1 ? '' : 's'}`}>
            <ShoppingBag className="size-5" />
            {itemCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex min-w-5 items-center justify-center rounded-full bg-terracotta px-1 text-[11px] leading-5 font-bold text-white">
                {itemCount > 99 ? '99+' : itemCount}
              </span>
            )}
          </button>
          {status === 'loading' ? (
            <span className="skeleton size-10 rounded-full" aria-hidden />
          ) : user ? (
            <AccountMenu />
          ) : (
            <Link to="/login" className="ml-1 hidden h-10 items-center whitespace-nowrap rounded-full bg-ink px-4 text-sm font-semibold text-cream hover:bg-ink-soft sm:inline-flex">
              Sign in
            </Link>
          )}
        </div>
      </div>
      {searchOpen && (
        <div className="container-page pb-3 md:hidden">
          <SearchBox autoFocus onNavigate={() => setSearchOpen(false)} />
        </div>
      )}

      <SlideOverDrawer open={mobileOpen} onClose={() => setMobileOpen(false)} title="Menu" side="left" width="max-w-xs">
        <nav aria-label="Mobile" className="flex flex-col p-3" onClick={() => setMobileOpen(false)}>
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className="rounded-xl px-4 py-3 font-display text-lg hover:bg-cream">
              {n.label}
            </Link>
          ))}
          <Link to="/shop?category=seasonal-specials" className="rounded-xl px-4 py-3 font-display text-lg hover:bg-cream">
            Seasonal
          </Link>
          <div className="my-3 border-t border-line" />
          {user ? (
            <>
              <Link to="/account/orders" className="rounded-xl px-4 py-3 text-sm font-medium hover:bg-cream">
                My orders
              </Link>
              <Link to="/account/wishlist" className="rounded-xl px-4 py-3 text-sm font-medium hover:bg-cream">
                Wishlist
              </Link>
              <Link to="/account/profile" className="rounded-xl px-4 py-3 text-sm font-medium hover:bg-cream">
                Profile
              </Link>
              {user.role === 'admin' && (
                <Link to="/admin" className="rounded-xl px-4 py-3 text-sm font-medium hover:bg-cream">
                  Admin dashboard
                </Link>
              )}
            </>
          ) : (
            <>
              <Link to="/login" className="rounded-xl px-4 py-3 text-sm font-semibold hover:bg-cream">
                Sign in
              </Link>
              <Link to="/register" className="rounded-xl px-4 py-3 text-sm font-semibold hover:bg-cream">
                Create an account
              </Link>
            </>
          )}
        </nav>
      </SlideOverDrawer>
    </header>
  );
}
