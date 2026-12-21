import Logo from './Logo';

const IMG = 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=1200&q=80';

/** Split-screen layout for login / register / password pages. */
export default function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-ink lg:block">
        <img src={IMG} alt="Golden croissants fresh from the oven" className="absolute inset-0 size-full object-cover opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" aria-hidden />
        <div className="absolute inset-x-0 bottom-0 p-12 text-cream">
          <p className="font-display text-4xl leading-tight italic">“Good bread takes time. So does everything worth waiting for.”</p>
          <p className="mt-4 text-sm text-cream/70">— The bakers at Artisan Bakery, Lalitpur</p>
        </div>
      </div>
      <main id="main" className="flex flex-col px-5 py-8 sm:px-10">
        <Logo />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-4xl font-semibold">{title}</h1>
          {subtitle && <p className="mt-2 text-ink-soft">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-sm text-muted">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
