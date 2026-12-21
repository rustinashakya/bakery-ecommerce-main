import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Mail, Phone, MapPin } from 'lucide-react';
import { AdminPageHeader, SearchInput, Table, Td, Th } from '../../components/admin/AdminUI';
import SlideOverDrawer from '../../components/ui/SlideOverDrawer';
import { OrderStatusBadge } from '../../components/ui/Badge';
import Pagination from '../../components/ui/Pagination';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBlock, TableSkeleton } from '../../components/ui/Skeleton';
import useApi from '../../hooks/useApi';
import useDebounce from '../../hooks/useDebounce';
import { adminApi } from '../../api/services';
import { formatDate, formatNPR, initials } from '../../utils/format';

function CustomerDrawer({ id, onClose }) {
  const { data, loading, error, reload } = useApi(() => adminApi.customer(id), [id]);
  const c = data?.customer;
  return (
    <SlideOverDrawer open onClose={onClose} title={c?.name || 'Customer'} subtitle={c ? `Customer since ${formatDate(c.createdAt)}` : undefined} width="max-w-lg">
      {loading ? (
        <div className="p-6">
          <LoadingBlock lines={8} />
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <div className="space-y-6 p-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="card p-4">
              <p className="text-xs text-muted">Orders</p>
              <p className="font-display text-2xl font-semibold">{c.orderCount}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-muted">Total spent</p>
              <p className="font-display text-2xl font-semibold">{formatNPR(c.totalSpent)}</p>
            </div>
          </div>
          <div className="space-y-1.5 text-sm">
            <p className="flex items-center gap-2"><Mail className="size-4 text-muted" aria-hidden /><a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a></p>
            {c.phone && <p className="flex items-center gap-2"><Phone className="size-4 text-muted" aria-hidden />{c.phone}</p>}
            {c.addresses?.map((a) => (
              <p key={a._id} className="flex items-start gap-2 text-ink-soft">
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span>
                  <strong className="font-semibold text-ink">{a.label}{a.isDefault ? ' (default)' : ''}:</strong> {a.street}, {a.area}, {a.city}
                </span>
              </p>
            ))}
          </div>
          <div>
            <h3 className="mb-2 text-lg font-semibold">Recent orders</h3>
            {!data.recentOrders?.length ? (
              <p className="text-sm text-muted">No orders yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.recentOrders.map((o) => (
                  <li key={o._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <Link to={`/admin/orders?open=${o._id}`} className="font-semibold hover:text-terracotta-deep">
                      {o.orderNumber}
                    </Link>
                    <span className="text-xs text-muted">{formatDate(o.createdAt)}</span>
                    <OrderStatusBadge status={o.status} fulfillmentType={o.fulfillment?.type} />
                    <span className="font-semibold tabular-nums">{formatNPR(o.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </SlideOverDrawer>
  );
}

export default function Customers() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [open, setOpen] = useState(null);
  const debounced = useDebounce(search.trim(), 300);
  const list = useApi(() => adminApi.customers({ page, limit: 20, search: debounced, sort }), [page, debounced, sort]);

  return (
    <div>
      <AdminPageHeader title="Customers" description="Who’s been eating our bread." />
      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Name or email" className="w-full sm:w-72" />
          <select aria-label="Sort" className="input h-10 w-auto" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            <option value="newest">Newest</option>
            <option value="total_spent">Top spenders</option>
            <option value="order_count">Most orders</option>
          </select>
        </div>
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <TableSkeleton cols={5} />
        ) : !list.data?.length ? (
          <EmptyState compact icon={Users} title="No customers found" description="Try a different search." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Phone</Th>
                <Th>Joined</Th>
                <Th>Orders</Th>
                <Th>Total spent</Th>
                <Th>Last order</Th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((c) => (
                <tr key={c._id} className="cursor-pointer hover:bg-cream/40" onClick={() => setOpen(c._id)}>
                  <Td>
                    <button type="button" className="flex items-center gap-3 text-left" onClick={(e) => { e.stopPropagation(); setOpen(c._id); }}>
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-cream-dark text-xs font-bold">{initials(c.name)}</span>
                      <span>
                        <span className="block font-semibold">{c.name}</span>
                        <span className="block text-xs text-muted">{c.email}</span>
                      </span>
                    </button>
                  </Td>
                  <Td>{c.phone || '—'}</Td>
                  <Td className="whitespace-nowrap">{formatDate(c.createdAt)}</Td>
                  <Td className="tabular-nums">{c.orderCount}</Td>
                  <Td className="font-semibold tabular-nums">{formatNPR(c.totalSpent)}</Td>
                  <Td className="whitespace-nowrap">{c.lastOrderAt ? formatDate(c.lastOrderAt) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination className="p-4" pagination={list.meta?.pagination} onChange={setPage} />
      </div>
      {open && <CustomerDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
