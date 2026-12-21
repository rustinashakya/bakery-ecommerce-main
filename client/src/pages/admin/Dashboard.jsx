import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Wallet, ShoppingCart, Receipt, PackageX, ArrowRight, Clock, PenLine } from 'lucide-react';
import { AdminPageHeader, Tabs } from '../../components/admin/AdminUI';
import { OrderStatusBadge, PaymentStatusBadge } from '../../components/ui/Badge';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import useApi from '../../hooks/useApi';
import { adminApi } from '../../api/services';
import { formatNPR, formatScheduledDate, formatSlot } from '../../utils/format';
import { ORDER_STATUSES } from '../../config/business';

function Kpi({ icon: Icon, label, value, sub, tone = 'terracotta', to }) {
  const tones = { terracotta: 'bg-terracotta-light text-terracotta-deep', sage: 'bg-sage-light text-sage', honey: 'bg-honey-light text-[#7a4f0f]', danger: 'bg-danger-light text-danger' };
  const body = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-muted">{label}</p>
        <span className={`flex size-10 items-center justify-center rounded-xl ${tones[tone]}`}>
          <Icon className="size-5" aria-hidden />
        </span>
      </div>
      <p className="mt-3 font-display text-3xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </>
  );
  return to ? (
    <Link to={to} className="card block p-5 transition hover:shadow-soft">
      {body}
    </Link>
  ) : (
    <div className="card p-5">{body}</div>
  );
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lift">
      <p className="font-semibold">{formatScheduledDate(d.date, { year: 'numeric' })}</p>
      <p className="mt-1 text-ink-soft">
        Revenue <strong className="text-ink">{formatNPR(d.revenue)}</strong>
      </p>
      <p className="text-ink-soft">
        Orders <strong className="text-ink">{d.orders}</strong>
      </p>
    </div>
  );
}

const compactNPR = (v) => (v >= 1000 ? `Rs. ${Math.round(v / 100) / 10}k` : `Rs. ${v}`);

export default function Dashboard() {
  const [range, setRange] = useState('7d');
  const { data, loading, error, reload } = useApi(() => adminApi.stats(range), [range], { refetchOnFocus: true });
  // lowStockThreshold is admin-only (not in the public settings) — read it from GET /admin/settings.
  const adminSettings = useApi(() => adminApi.getSettings(), []);
  const threshold = adminSettings.data?.settings?.lowStockThreshold;

  if (error) return <ErrorState error={error} onRetry={reload} />;
  const k = data?.kpis;
  const maxStatus = data ? Math.max(1, ...Object.values(data.statusBreakdown || {})) : 1;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Dashboard"
        description="Today’s bakery at a glance."
        actions={<Tabs label="Range" value={range} onChange={setRange} tabs={[{ value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }]} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading && !data ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)
        ) : (
          <>
            <Kpi icon={Wallet} label="Total revenue (paid)" value={formatNPR(k.totalRevenue)} sub={`${formatNPR(k.rangeRevenue)} in the last ${range === '7d' ? '7' : '30'} days`} />
            <Kpi icon={ShoppingCart} label="Orders" value={k.totalOrders.toLocaleString('en-IN')} sub={`${k.rangeOrders} in range · ${k.pendingOrders} pending`} tone="sage" to="/admin/orders" />
            <Kpi icon={Receipt} label="Average order value" value={formatNPR(k.averageOrderValue)} sub={`${k.paidOrders} paid orders`} tone="honey" />
            <Kpi icon={PackageX} label="Low stock" value={k.lowStockCount} sub={typeof threshold === 'number' ? `Products with ${threshold} or fewer left` : 'At or below the low-stock threshold'} tone="danger" to="/admin/products?lowStock=true" />
          </>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card p-5 xl:col-span-2" aria-labelledby="rev-heading">
          <h2 id="rev-heading" className="text-xl font-semibold">
            Revenue
          </h2>
          <p className="text-xs text-muted">Paid orders per day (Kathmandu time)</p>
          <div className="mt-4 h-72">
            {loading && !data ? (
              <Skeleton className="size-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.revenueSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#C85A32" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#C85A32" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#EAE2D6" strokeDasharray="0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d) => formatScheduledDate(d, { weekday: undefined })}
                    tick={{ fontSize: 11, fill: '#6B5E55' }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis tickFormatter={compactNPR} tick={{ fontSize: 11, fill: '#6B5E55' }} axisLine={false} tickLine={false} width={64} allowDecimals={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ stroke: '#1F1916', strokeOpacity: 0.25 }} />
                  <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#C85A32" strokeWidth={2} fill="url(#revFill)" activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
          {data && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-xs font-semibold text-muted">View as table</summary>
              <table className="mt-2 w-full text-xs">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1">Date</th>
                    <th className="py-1 text-right">Revenue</th>
                    <th className="py-1 text-right">Orders</th>
                  </tr>
                </thead>
                <tbody>
                  {data.revenueSeries.map((r) => (
                    <tr key={r.date} className="border-t border-line">
                      <td className="py-1">{r.date}</td>
                      <td className="py-1 text-right tabular-nums">{formatNPR(r.revenue)}</td>
                      <td className="py-1 text-right tabular-nums">{r.orders}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </section>

        <section className="card p-5" aria-labelledby="status-heading">
          <h2 id="status-heading" className="text-xl font-semibold">
            Order status
          </h2>
          {loading && !data ? (
            <Skeleton className="mt-4 h-60" />
          ) : (
            <ul className="mt-4 space-y-3">
              {ORDER_STATUSES.map((s) => {
                const n = data.statusBreakdown?.[s] || 0;
                return (
                  <li key={s}>
                    <Link to={`/admin/orders?status=${encodeURIComponent(s)}`} className="block rounded-lg hover:bg-cream">
                      <div className="flex justify-between text-sm">
                        <span className="text-ink-soft">{s}</span>
                        <span className="font-semibold tabular-nums">{n}</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-cream-dark">
                        <div className={`h-full rounded-full ${s === 'Cancelled' ? 'bg-muted' : 'bg-terracotta'}`} style={{ width: `${(n / maxStatus) * 100}%` }} />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {data?.paymentBreakdown && (
            <p className="mt-5 border-t border-line pt-3 text-xs text-muted">
              Payment mix: Card {data.paymentBreakdown.Stripe ?? 0} · eSewa {data.paymentBreakdown.eSewa ?? 0} · Khalti {data.paymentBreakdown.Khalti ?? 0} · COD {data.paymentBreakdown.COD ?? 0}
            </p>
          )}
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card xl:col-span-2" aria-labelledby="recent-heading">
          <div className="flex items-center justify-between p-5 pb-3">
            <h2 id="recent-heading" className="text-xl font-semibold">
              Recent orders
            </h2>
            <Link to="/admin/orders" className="inline-flex items-center gap-1 text-sm font-semibold text-terracotta-deep">
              All orders <ArrowRight className="size-4" />
            </Link>
          </div>
          {loading && !data ? (
            <div className="space-y-2 p-5">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : !data.recentOrders?.length ? (
            <p className="p-5 text-sm text-muted">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.recentOrders.map((o) => (
                <li key={o._id}>
                  <Link to={`/admin/orders?open=${o._id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-cream/60">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-sm font-semibold">
                        {o.orderNumber}
                        {o.hasInscription && <PenLine className="size-3.5 text-terracotta" aria-label="Has inscription" />}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {o.customer?.name} · {formatScheduledDate(o.fulfillment?.scheduledDate)} {formatSlot(o.fulfillment?.timeSlot)}
                      </p>
                    </div>
                    <OrderStatusBadge status={o.status} fulfillmentType={o.fulfillment?.type} />
                    <PaymentStatusBadge status={o.paymentStatus} method={o.paymentMethod} />
                    <span className="w-24 text-right text-sm font-semibold tabular-nums">{formatNPR(o.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="card p-5" aria-labelledby="low-heading">
            <h2 id="low-heading" className="flex items-center gap-2 text-xl font-semibold">
              <Clock className="size-5 text-danger" aria-hidden /> Low stock
            </h2>
            {loading && !data ? (
              <Skeleton className="mt-4 h-32" />
            ) : !data.lowStock?.length ? (
              <p className="mt-3 text-sm text-muted">Everything is well stocked.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {data.lowStock.map((p) => (
                  <li key={p._id} className="flex items-center gap-3 py-2.5">
                    <img src={p.primaryImage} alt="" className="size-10 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${p.stock === 0 ? 'bg-danger text-white' : 'bg-honey-light text-[#7a4f0f]'}`}>{p.stock} left</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <Link to="/admin/products?lowStock=true" className="inline-flex items-center gap-1 text-sm font-semibold text-terracotta-deep">
                Update stock <ArrowRight className="size-4" />
              </Link>
              {typeof threshold === 'number' && (
                <Link to="/admin/settings#operations" className="text-xs text-muted hover:text-ink">
                  Alert threshold: {threshold}
                </Link>
              )}
            </div>
          </section>
          <section className="card p-5" aria-labelledby="top-heading">
            <h2 id="top-heading" className="text-xl font-semibold">
              Top sellers
            </h2>
            {loading && !data ? (
              <Skeleton className="mt-4 h-32" />
            ) : (
              <ol className="mt-3 space-y-2.5">
                {(data.topProducts || []).map((p, i) => (
                  <li key={p._id} className="flex items-center gap-3">
                    <span className="w-4 text-sm font-bold text-muted">{i + 1}</span>
                    <img src={p.primaryImage} alt="" className="size-10 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className="text-xs text-muted tabular-nums">{p.soldCount} sold</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
