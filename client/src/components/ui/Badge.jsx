import { paymentLabel } from '../../utils/payment';

const TONES = {
  neutral: 'bg-cream-dark text-ink-soft border-line',
  sage: 'bg-sage-light text-sage border-sage/20',
  terracotta: 'bg-terracotta-light text-terracotta-deep border-terracotta/20',
  honey: 'bg-honey-light text-[#7a4f0f] border-honey/30',
  danger: 'bg-danger-light text-danger border-danger/20',
  ink: 'bg-ink text-cream border-ink',
  white: 'bg-white/90 text-ink border-white/60 backdrop-blur',
};

export default function Badge({ tone = 'neutral', className = '', icon: Icon, children, size = 'sm' }) {
  const sz = size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap ${sz} ${TONES[tone]} ${className}`}>
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

const ORDER_TONES = {
  Pending: 'honey',
  Confirmed: 'terracotta',
  Baking: 'terracotta',
  'Out for Delivery': 'sage',
  'Ready for Pickup': 'sage',
  Delivered: 'sage',
  Cancelled: 'danger',
};
const PAYMENT_TONES = { Pending: 'honey', Paid: 'sage', Failed: 'danger', 'Refund Due': 'danger', Refunded: 'neutral' };

export function OrderStatusBadge({ status, fulfillmentType }) {
  const label = status === 'Delivered' && fulfillmentType === 'pickup' ? 'Picked up' : status;
  return <Badge tone={ORDER_TONES[status] || 'neutral'}>{label}</Badge>;
}

export function PaymentStatusBadge({ status, method }) {
  return (
    <Badge tone={PAYMENT_TONES[status] || 'neutral'}>
      {method ? `${paymentLabel(method)} · ` : ''}
      {status}
    </Badge>
  );
}
