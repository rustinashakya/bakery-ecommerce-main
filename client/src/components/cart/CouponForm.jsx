import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Tag, X } from 'lucide-react';
import Button from '../ui/Button';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';

export default function CouponForm() {
  const { cart, isGuest, applyCoupon, removeCoupon, busy } = useCart();
  const toast = useToast();
  const location = useLocation();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  if (isGuest) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-xs text-muted">
        <Tag className="size-4 shrink-0" aria-hidden />
        <span>
          Have a promo code?{' '}
          <Link className="font-semibold text-terracotta-deep underline-offset-2 hover:underline" to={`/login?redirect=${encodeURIComponent(location.pathname)}`}>
            Sign in
          </Link>{' '}
          to apply it.
        </span>
      </p>
    );
  }

  if (cart.coupon) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-sage/30 bg-sage-light/60 px-3 py-2.5">
        <p className="flex items-center gap-2 text-sm text-sage">
          <Tag className="size-4" aria-hidden />
          <span>
            <strong className="font-semibold">{cart.coupon.code}</strong>
            {cart.coupon.description ? ` — ${cart.coupon.description}` : ''}
          </span>
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => removeCoupon().catch((e) => toast.error(e))}
          className="rounded-md p-1 text-sage hover:bg-white"
          aria-label={`Remove promo code ${cart.coupon.code}`}
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    // Strip every whitespace character (pasted codes often carry spaces/newlines); empty → no request.
    const value = code.replace(/\s+/g, '').toUpperCase();
    if (!value) {
      setError('Enter a promo code.');
      return;
    }
    if (!/^[A-Z0-9]{3,20}$/.test(value)) {
      setError('Promo codes are 3–20 letters or numbers.');
      return;
    }
    setError('');
    try {
      const msg = await applyCoupon(value);
      toast.success(msg || `Coupon ${value} applied`);
      setCode('');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="coupon-code" className="sr-only">
        Promo code
      </label>
      <div className="flex gap-2">
        <input
          id="coupon-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            if (error) setError('');
          }}
          placeholder="Promo code"
          maxLength={30}
          className="input uppercase"
          aria-invalid={!!error || undefined}
          aria-describedby={error ? 'coupon-error' : undefined}
        />
        <Button type="submit" variant="dark" loading={busy} disabled={!code.trim()}>
          Apply
        </Button>
      </div>
      {error && (
        <p id="coupon-error" className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
