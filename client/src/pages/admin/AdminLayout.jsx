import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Package, ClipboardList, FolderTree, TicketPercent, Users, MessageSquareText, PanelLeftClose, PanelLeftOpen, Menu, Store, LogOut, Settings2 } from 'lucide-react';
import Logo from '../../components/layout/Logo';
import SlideOverDrawer from '../../components/ui/SlideOverDrawer';
import { PageSpinner } from '../../components/ui/Spinner';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { initials } from '../../utils/format';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/orders', label: 'Orders', icon: ClipboardList },
  { to: '/admin/products', label: 'Products', icon: Package },
  { to: '/admin/categories', label: 'Categories', icon: FolderTree },
  { to: '/admin/coupons', label: 'Promo codes', icon: TicketPercent },
  { to: '/admin/customers', label: 'Customers', icon: Users },
  { to: '/admin/reviews', label: 'Reviews', icon: MessageSquareText },
  { to: '/admin/settings', label: 'Store settings', icon: Settings2 },
];

function NavItems({ collapsed, onNavigate }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1 p-3">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${collapsed ? 'justify-center' : ''} ${isActive ? 'bg-terracotta text-white shadow-sm' : 'text-cream/75 hover:bg-cream/10 hover:text-cream'}`
          }
        >
          <Icon className="size-5 shrink-0" aria-hidden />
          <span className={collapsed ? 'sr-only' : ''}>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);

  const signOut = async () => {
    await logout().catch(() => {});
    toast.success('Signed out');
    navigate('/');
  };

  return (
    <div className="flex min-h-screen bg-cream">
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col bg-ink transition-[width] duration-200 lg:flex ${collapsed ? 'w-20' : 'w-64'}`}>
        <div className={`flex h-16 items-center border-b border-cream/10 ${collapsed ? 'justify-center' : 'px-5'}`}>
          {collapsed ? (
            <Link to="/admin" className="flex size-9 items-center justify-center rounded-xl bg-terracotta font-display text-lg font-bold text-white" aria-label="Dashboard">
              A
            </Link>
          ) : (
            <Logo to="/admin" light />
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavItems collapsed={collapsed} />
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="m-3 flex items-center justify-center gap-2 rounded-xl py-2 text-sm text-cream/60 hover:bg-cream/10 hover:text-cream"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="size-5" /> : <><PanelLeftClose className="size-5" /> Collapse</>}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-cream/80 px-4 backdrop-blur-md sm:px-6">
          <button type="button" className="-ml-1 rounded-lg p-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Open admin menu">
            <Menu className="size-6" />
          </button>
          <p className="font-display text-lg font-semibold lg:hidden">Bakery admin</p>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-soft hover:bg-white">
              <Store className="size-4" /> <span className="hidden sm:inline">View store</span>
            </Link>
            <div className="hidden items-center gap-2.5 border-l border-line pl-3 sm:flex">
              <span className="flex size-9 items-center justify-center rounded-full bg-ink text-xs font-bold text-cream">{initials(user?.name)}</span>
              <div className="text-sm leading-tight">
                <p className="font-semibold">{user?.name}</p>
                <p className="text-xs text-muted">Administrator</p>
              </div>
            </div>
            <button type="button" onClick={signOut} className="rounded-xl p-2 text-muted hover:bg-white hover:text-ink" aria-label="Sign out">
              <LogOut className="size-5" />
            </button>
          </div>
        </header>
        <main id="main" className="flex-1 p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<PageSpinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <SlideOverDrawer open={mobile} onClose={() => setMobile(false)} title="Bakery admin" side="left" width="max-w-xs">
        <div className="min-h-full bg-ink">
          <NavItems onNavigate={() => setMobile(false)} />
        </div>
      </SlideOverDrawer>
    </div>
  );
}
