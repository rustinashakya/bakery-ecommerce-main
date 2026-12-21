import { Link, useSearchParams } from 'react-router-dom';
import { Package, ChevronRight, PenLine } from 'lucide-react';
import { OrderStatusBadge, PaymentStatusBadge } from '../../../components/ui/Badge';
import EmptyState from '../../../components/ui/EmptyState';
import ErrorState from '../../../components/ui/ErrorState';
import Pagination from '../../../components/ui/Pagination';
import Button from '../../../components/ui/Button';
import Skeleton from '../../../components/ui/Skeleton';
import useApi from '../../../hooks/useApi';
import { ordersApi } from '../../../api/services';
import { formatDate, formatNPR, formatScheduledDate, formatSlot, pluralize } from '../../../utils/format';
import { ORDER_STATUSES } from '../../../config/business';

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const status = params.get('status') || '';
  const { data, meta, loading, error, reload } = useApi(() => ordersApi.mine({ page, limit: 10, status }), [page, status], { refetchOnFocus: true });

  const set = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Order history</h2>
        <label className="flex items-center gap-2 text-sm text-muted">
          Status
          <select className="input h-9 w-auto py-1" value={status} onChange={(e) => set({ status: e.target.value, page: '' })}>
            <option value="">All orders</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState
          icon={Package}
          title={status ? `No ${status.toLowerCase()} orders` : 'No orders yet'}
          description={status ? 'Try another status filter.' : 'Your first warm loaf is just a few clicks away.'}
          action={<Button to="/shop">Start shopping</Button>}
        />
      ) : (
        <ul className="space-y-3">
          {data.map((o) => (
            <li key={o._id}>
              <Link to={`/account/orders/${o._id}`} className="card flex items-center gap-4 p-4 transition hover:border-ink/20 hover:shadow-soft sm:p-5">
                <img src={o.previewImage} alt="" className="size-16 shrink-0 rounded-xl bg-cream-dark object-cover sm:size-20" loading="lazy" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{o.orderNumber}</p>
                    <OrderStatusBadge status={o.status} fulfillmentType={o.fulfillment?.type} />
                    <PaymentStatusBadge status={o.paymentStatus} method={o.paymentMethod} />
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    Placed {formatDate(o.createdAt)} · {pluralize(o.itemCount, 'item')} ·{' '}
                    {o.fulfillment?.type === 'pickup' ? 'Pickup' : 'Delivery'} {formatScheduledDate(o.fulfillment?.scheduledDate)}, {formatSlot(o.fulfillment?.timeSlot)}
                  </p>
                  {o.hasInscription && (
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-terracotta-deep">
                      <PenLine className="size-3" aria-hidden /> Includes an inscription
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{formatNPR(o.total)}</p>
                  <ChevronRight className="ml-auto size-5 text-muted" aria-hidden />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination className="mt-8" pagination={meta?.pagination} onChange={(p) => set({ page: String(p) })} />
    </div>
  );
}
