import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardList, PenLine, Truck, Store } from 'lucide-react';
import { AdminPageHeader, SearchInput, Table, Tabs, Td, Th } from '../../components/admin/AdminUI';
import OrderDrawer from '../../components/admin/OrderDrawer';
import { OrderStatusBadge, PaymentStatusBadge } from '../../components/ui/Badge';
import Pagination from '../../components/ui/Pagination';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { TableSkeleton } from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { adminApi } from '../../api/services';
import { formatDate, formatNPR, formatScheduledDate, formatSlot } from '../../utils/format';
import { ORDER_STATUSES, PAYMENT_STATUSES } from '../../config/business';

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search.trim(), 300);
  const get = (k, d = '') => params.get(k) || d;
  const page = Math.max(1, Number(get('page')) || 1);
  const status = get('status');
  const openId = get('open');

  const filters = {
    page,
    limit: 20,
    status,
    paymentMethod: get('paymentMethod'),
    paymentStatus: get('paymentStatus'),
    fulfillmentType: get('fulfillmentType'),
    dateField: get('dateField'),
    dateFrom: get('dateFrom'),
    dateTo: get('dateTo'),
    hasInscription: get('hasInscription'),
    sort: get('sort'),
    search: debounced,
  };
  const list = useApi(() => adminApi.orders(filters), [params.toString(), debounced]);

  const set = (patch, resetPage = true) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next);
  };

  const counts = list.meta?.statusCounts || {};
  const tabs = [{ value: '', label: 'All', count: counts.all }, ...ORDER_STATUSES.map((s) => ({ value: s, label: s, count: counts[s] }))];

  return (
    <div>
      <AdminPageHeader title="Orders" description="Production queue, payments and fulfilment." />
      <Tabs label="Order status" value={status} onChange={(v) => set({ status: v })} tabs={tabs} />

      <div className="card mt-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              if (page !== 1) set({});
            }}
            placeholder="Order no. or customer email"
            className="w-full sm:w-64"
          />
          <select aria-label="Payment method" className="input h-10 w-auto" value={filters.paymentMethod} onChange={(e) => set({ paymentMethod: e.target.value })}>
            <option value="">Any payment</option>
            <option value="Stripe">Card (Stripe)</option>
            <option value="eSewa">eSewa</option>
            <option value="Khalti">Khalti</option>
            <option value="COD">COD</option>
          </select>
          <select aria-label="Payment status" className="input h-10 w-auto" value={filters.paymentStatus} onChange={(e) => set({ paymentStatus: e.target.value })}>
            <option value="">Any payment status</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select aria-label="Fulfilment" className="input h-10 w-auto" value={filters.fulfillmentType} onChange={(e) => set({ fulfillmentType: e.target.value })}>
            <option value="">Delivery & pickup</option>
            <option value="delivery">Delivery</option>
            <option value="pickup">Pickup</option>
          </select>
          <select aria-label="Date field" className="input h-10 w-auto" value={filters.dateField || 'scheduledDate'} onChange={(e) => set({ dateField: e.target.value === 'scheduledDate' ? '' : e.target.value })}>
            <option value="scheduledDate">Scheduled for</option>
            <option value="createdAt">Placed on</option>
          </select>
          <input type="date" aria-label="From date" className="input h-10 w-auto" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
          <input type="date" aria-label="To date" className="input h-10 w-auto" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={(e) => set({ dateTo: e.target.value })} />
          <select aria-label="Sort" className="input h-10 w-auto" value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="scheduled">By schedule</option>
            <option value="total_desc">Highest total</option>
          </select>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-terracotta" checked={filters.hasInscription === 'true'} onChange={(e) => set({ hasInscription: e.target.checked ? 'true' : '' })} />
            Inscriptions only
          </label>
        </div>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <TableSkeleton cols={6} />
        ) : !list.data?.length ? (
          <EmptyState compact icon={ClipboardList} title="No orders here" description="Nothing matches these filters right now." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th>Customer</Th>
                <Th>Scheduled</Th>
                <Th>Status</Th>
                <Th>Payment</Th>
                <Th className="text-right">Total</Th>
              </tr>
            </thead>
            <tbody className={list.loading ? 'opacity-60' : ''}>
              {list.data.map((o) => (
                <tr key={o._id} className={`cursor-pointer hover:bg-cream/50 ${o.hasInscription ? 'bg-terracotta-light/25' : ''}`} onClick={() => set({ open: o._id }, false)}>
                  <Td>
                    <button type="button" className="text-left font-semibold hover:text-terracotta-deep" onClick={(e) => { e.stopPropagation(); set({ open: o._id }, false); }}>
                      {o.orderNumber}
                    </button>
                    <p className="text-xs text-muted">{formatDate(o.createdAt)} · {o.itemCount} items</p>
                    {o.inscriptions?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {o.inscriptions.map((t, i) => (
                          <span key={i} className="inline-flex max-w-56 items-center gap-1 rounded-md border border-terracotta/40 bg-terracotta px-1.5 py-0.5 text-[11px] font-semibold text-white">
                            <PenLine className="size-3 shrink-0" aria-hidden />
                            <span className="truncate">“{t}”</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <p className="font-medium">{o.customer?.name}</p>
                    <p className="text-xs text-muted">{o.customer?.phone || o.customer?.email}</p>
                  </Td>
                  <Td className="whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-extrabold uppercase ${o.fulfillment?.type === 'pickup' ? 'bg-sage-light text-sage' : 'bg-terracotta-light text-terracotta-deep'}`}>
                      {o.fulfillment?.type === 'pickup' ? <Store className="size-3" aria-hidden /> : <Truck className="size-3" aria-hidden />}
                      {o.fulfillment?.type === 'pickup' ? 'Pickup' : 'Delivery'}
                    </span>
                    <p className="mt-1 font-semibold">{formatScheduledDate(o.fulfillment?.scheduledDate)}</p>
                    <p className="text-xs text-muted">{formatSlot(o.fulfillment?.timeSlot)}</p>
                  </Td>
                  <Td>
                    <OrderStatusBadge status={o.status} fulfillmentType={o.fulfillment?.type} />
                  </Td>
                  <Td>
                    <PaymentStatusBadge status={o.paymentStatus} method={o.paymentMethod} />
                  </Td>
                  <Td className="text-right font-semibold tabular-nums">{formatNPR(o.total)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination className="p-4" pagination={list.meta?.pagination} onChange={(p) => set({ page: String(p) }, false)} />
      </div>

      {openId && <OrderDrawer orderId={openId} onClose={() => set({ open: '' }, false)} onChanged={list.reload} />}
    </div>
  );
}
