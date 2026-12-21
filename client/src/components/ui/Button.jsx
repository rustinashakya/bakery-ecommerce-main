import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import Spinner from './Spinner';

const VARIANTS = {
  primary: 'bg-terracotta-deep text-white hover:bg-[#8f3d1e] shadow-sm',
  accent: 'bg-terracotta text-white hover:bg-terracotta-deep shadow-sm',
  secondary: 'bg-white text-ink border border-line hover:border-ink/30 hover:bg-cream',
  ghost: 'text-ink-soft hover:bg-cream-dark hover:text-ink',
  dark: 'bg-ink text-cream hover:bg-ink-soft',
  danger: 'bg-danger text-white hover:bg-[#912018]',
  'danger-ghost': 'text-danger hover:bg-danger-light',
  sage: 'bg-sage text-white hover:bg-[#2f5541]',
};
const SIZES = {
  xs: 'h-8 px-2.5 text-xs gap-1.5 rounded-lg',
  sm: 'h-9 px-3.5 text-sm gap-1.5 rounded-xl',
  md: 'h-11 px-5 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-2xl',
  icon: 'size-10 rounded-xl',
  'icon-sm': 'size-8 rounded-lg',
};

const Button = forwardRef(function Button(
  { as, to, href, variant = 'primary', size = 'md', loading = false, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  const cls = `inline-flex select-none items-center justify-center font-semibold whitespace-nowrap transition duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
  const content = (
    <>
      {loading && <Spinner className="size-4" />}
      {children}
    </>
  );
  if (to) {
    return (
      <Link ref={ref} to={to} className={cls} {...rest}>
        {content}
      </Link>
    );
  }
  if (href || as === 'a') {
    return (
      <a ref={ref} href={href} className={cls} {...rest}>
        {content}
      </a>
    );
  }
  return (
    <button ref={ref} type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
});

export default Button;
