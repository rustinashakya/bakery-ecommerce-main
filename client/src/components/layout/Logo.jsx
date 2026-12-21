import { Link } from 'react-router-dom';
import { Wheat } from 'lucide-react';

export default function Logo({ to = '/', className = '', light = false }) {
  return (
    <Link to={to} className={`group inline-flex items-center gap-2.5 ${className}`} aria-label="Artisan Bakery — home">
      <span className="flex size-9 items-center justify-center rounded-xl bg-terracotta text-white shadow-sm transition group-hover:rotate-[-6deg]">
        <Wheat className="size-5" aria-hidden />
      </span>
      <span className={`font-display text-xl leading-none font-semibold ${light ? 'text-cream' : 'text-ink'}`}>
        Artisan<span className="text-terracotta italic"> Bakery</span>
      </span>
    </Link>
  );
}
