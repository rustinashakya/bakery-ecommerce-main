import { NavLink, Outlet } from 'react-router-dom';
import { Package, Heart, MapPin, User } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';

const LINKS = [
  { to: '/account/orders', label: 'Orders', icon: Package },
  { to: '/account/wishlist', label: 'Wishlist', icon: Heart },
  { to: '/account/addresses', label: 'Addresses', icon: MapPin },
  { to: '/account/profile', label: 'Profile', icon: User },
];

export default function AccountLayout() {
  const { user } = useAuth();
  return (
    <div className="container-page py-10">
      <header className="mb-8">
        <p className="eyebrow">My account</p>
        <h1 className="mt-2 text-4xl font-semibold">Hello, {user?.name?.split(' ')[0]}</h1>
      </header>
      <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Account" className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${isActive ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-white'}`
              }
            >
              <Icon className="size-4" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
