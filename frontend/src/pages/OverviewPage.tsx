import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Clock,
  Plus,
  RefreshCw,
  Store as StoreIcon,
} from 'lucide-react';
import { ConnectShopifyModal } from '../components/ConnectShopifyModal';
import { EmptyState, ErrorState } from '../components/DataStates';
import { StatusLabel } from '../components/StatusLabel';
import { SyncUnavailableNotice } from '../components/SyncControls';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { dashboardService } from '../services/dashboard.service';
import { syncService } from '../services/sync.service';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDateShort,
  formatNumber,
  formatRelativeTime,
} from '../utils/format';
import { getRoleCapabilities } from '../utils/permissions';
import { getSyncAvailability } from '../utils/syncAvailability';

function ChangeBadge({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className="font-mono text-xs font-medium text-emerald-700 tabular-nums">+{value}%</span>
  );
}

export function OverviewPage() {
  const { user, business, dataMode, setDataMode } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [range, setRange] = useState<'7d' | '14d'>('14d');
  const [chartMetric, setChartMetric] = useState<'sales' | 'orders'>('sales');
  const [connectOpen, setConnectOpen] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);

  const capabilities = getRoleCapabilities(user?.role || 'MEMBER');

  const { data, isLoading, error, reload } = useAsyncData(
    () => dashboardService.getOverview(dataMode, range),
    [dataMode, range, business?.id]
  );

  const syncAvailability = getSyncAvailability(data?.stores ?? null);

  const handleQuickSyncAll = async () => {
    setIsSyncingAll(true);
    try {
      const job = await syncService.triggerSync({ resource: 'ALL' }, dataMode);
      addToast({
        variant: 'info',
        title: 'Synchronization started',
        description: `Job ${job.id} is syncing products, orders, and customers.`,
      });
      await reload();

      if (dataMode === 'sample') {
        window.setTimeout(async () => {
          syncService.completeSampleSyncJob(job.id);
          await reload();
          setIsSyncingAll(false);
          addToast({
            variant: 'success',
            title: 'Sync completed',
            description: 'All sample stores are up to date.',
          });
        }, 900);
      } else {
        setIsSyncingAll(false);
      }
    } catch (err) {
      setIsSyncingAll(false);
      void reload();
      addToast({
        variant: 'error',
        title: 'Sync failed to start',
        description: err instanceof Error ? err.message : 'Unable to start synchronization.',
      });
    }
  };

  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={reload}
        onSwitchToSample={dataMode === 'api' ? () => setDataMode('sample') : undefined}
      />
    );
  }

  const firstName = user?.fullName?.split(' ')[0] || 'there';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {business?.name || 'Workspace'}
            {data?.metrics.lastSyncAt && (
              <>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                Last synchronized {formatRelativeTime(data.metrics.lastSyncAt)}
              </>
            )}
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Welcome back, {firstName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {capabilities.canTriggerSync && (
            <button
              type="button"
              onClick={handleQuickSyncAll}
              disabled={isSyncingAll || !syncAvailability.available}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors enabled:hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap sm:flex-none"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncingAll ? 'animate-spin text-teal-700' : 'text-slate-500'}`}
                aria-hidden="true"
              />
              {isSyncingAll ? 'Starting sync...' : 'Sync all stores'}
            </button>
          )}
          {capabilities.canConnectStores && (
            <button
              type="button"
              onClick={() => setConnectOpen(true)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:flex-none"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Connect Shopify
            </button>
          )}
        </div>
      </div>

      {capabilities.canTriggerSync && <SyncUnavailableNotice message={syncAvailability.message} />}

      {/* KPI Strip — 4-Column Single-Elevation Bar */}
      <section aria-label="Workspace key metrics">
        <div className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {isLoading || !data ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="p-5">
                <div className="h-3 w-28 animate-pulse rounded bg-slate-100" />
                <div className="mt-3 h-7 w-20 animate-pulse rounded bg-slate-100" />
                <div className="mt-2 h-3 w-32 animate-pulse rounded bg-slate-100" />
              </div>
            ))
          ) : (
            <>
              <div className="p-5">
                <p className="text-xs font-medium text-slate-500">Connected Shopify stores</p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <p className="font-[var(--font-display)] text-2xl font-bold text-slate-900 tabular-nums">
                    {formatNumber(data.metrics.connectedStoresCount)}
                  </p>
                  <Link
                    to="/stores"
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                  >
                    Manage
                  </Link>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {data.stores.filter((s) => s.status === 'ERROR').length > 0
                    ? `${data.stores.filter((s) => s.status === 'ERROR').length} store needs attention`
                    : data.metrics.connectedStoresCount > 0
                      ? 'No failed synchronizations'
                      : 'No stores connected yet'}
                </p>
              </div>

              <div className="p-4 sm:p-5 sm:border-l sm:border-slate-200 lg:border-l-0">
                <p className="text-xs font-medium text-slate-500">Synchronized products</p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <p className="font-[var(--font-display)] text-2xl font-bold text-slate-900 tabular-nums">
                    {formatNumber(data.metrics.totalProducts)}
                  </p>
                  <ChangeBadge value={data.metrics.productsChangePct} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">Across connected catalogs</p>
              </div>

              <div className="p-4 sm:p-5 sm:border-t sm:border-slate-200 lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">Total orders</p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <p className="font-[var(--font-display)] text-2xl font-bold text-slate-900 tabular-nums">
                    {formatNumber(data.metrics.totalOrders)}
                  </p>
                  <ChangeBadge value={data.metrics.ordersChangePct} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                  {formatCompactCurrency(
                    data.salesSeries.reduce((sum, point) => sum + point.sales, 0),
                    data.metrics.currency
                  )}{' '}
                  in the last {range === '7d' ? 7 : 14} days
                </p>
              </div>

              <div className="p-4 sm:p-5 sm:border-l sm:border-t sm:border-slate-200 lg:border-l-0 lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">Total customers</p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <p className="font-[var(--font-display)] text-2xl font-bold text-slate-900 tabular-nums">
                    {formatNumber(data.metrics.totalCustomers)}
                  </p>
                  <ChangeBadge value={data.metrics.customersChangePct} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">Profiles synced</p>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Primary Charts Row */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-label="Sales and catalog analytics">
        {/* Sales & Orders Trend Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {chartMetric === 'sales' ? 'Sales overview' : 'Orders over time'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Aggregated daily performance across connected Shopify stores
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMetric('sales')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    chartMetric === 'sales'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sales
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('orders')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    chartMetric === 'orders'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Orders
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setRange('7d')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    range === '7d'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  7 days
                </button>
                <button
                  type="button"
                  onClick={() => setRange('14d')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    range === '14d'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  14 days
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 h-64 w-full">
            {isLoading || !data ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-50" />
            ) : chartMetric === 'sales' ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data.salesSeries}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="shopsyncSalesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0F766E" stopOpacity={0.14} />
                      <stop offset="95%" stopColor="#0F766E" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), data.metrics.currency)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value) => [
                      formatCurrency(Number(value), data.metrics.currency),
                      'Gross sales',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#0F766E"
                    strokeWidth={2}
                    fill="url(#shopsyncSalesFill)"
                    activeDot={{ r: 4, fill: '#0F766E', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.salesSeries}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value) => [`${value} orders`, 'Daily volume']}
                  />
                  <Bar dataKey="orders" fill="#0F172A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Product Distribution Breakdown */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Product distribution</h2>
              <Link
                to="/products"
                className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
              >
                View catalog
              </Link>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Synchronized products grouped by type
            </p>

            <div className="mt-5 h-36 w-full">
              {isLoading || !data ? (
                <div className="h-full animate-pulse rounded-lg bg-slate-50" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.productDistribution}
                    layout="vertical"
                    margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
                  >
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={120}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      formatter={(value) => [`${value} products`, 'Synced SKUs']}
                    />
                    <Bar dataKey="count" fill="#0F766E" radius={[0, 4, 4, 0]} barSize={14} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {(data?.productDistribution || []).map((cat) => (
              <div key={cat.name} className="flex items-center justify-between py-2 text-xs">
                <span className="text-slate-600">{cat.name}</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {cat.count} <span className="text-slate-400">({cat.sharePct}%)</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Row: Store Health + Recent Sync Activity */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Connected Stores Status */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Store connection status</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Shopify GraphQL sync health by storefront
              </p>
            </div>
            <Link
              to="/stores"
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              All stores
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {!data || data.stores.length === 0 ? (
            <EmptyState
              icon={<StoreIcon className="h-5 w-5" />}
              title="No stores connected"
              description="Connect your first Shopify store to begin synchronizing products, orders, and customers."
              actionLabel={capabilities.canConnectStores ? 'Connect Shopify' : undefined}
              onAction={capabilities.canConnectStores ? () => setConnectOpen(true) : undefined}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.stores.map((store) => (
                <div
                  key={store.id}
                  className="flex items-start justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{store.name}</p>
                    <p className="truncate font-mono text-xs text-slate-500">
                      {store.shopifyDomain}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      {formatNumber(store.productsCount)} products · {formatNumber(store.ordersCount)} orders
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusLabel status={store.status} />
                    <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatRelativeTime(store.lastSyncedAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Sync Activity */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent synchronization activity</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Latest synchronization runs
              </p>
            </div>
            <Link
              to="/sync"
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Sync logs
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {/* Mobile Sync Activity Cards */}
          <div className="divide-y divide-slate-100 md:hidden">
            {(data?.recentSyncJobs || []).map((job) => (
              <div key={job.id} className="space-y-1.5 px-4 py-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{job.storeName}</p>
                    {job.isHistorical && <StatusLabel status="HISTORICAL" />}
                  </div>
                  <StatusLabel status={job.status} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                  <span>
                    {job.resource.charAt(0) + job.resource.slice(1).toLowerCase()} ·{' '}
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatNumber(job.recordsSynced)} records
                    </span>
                  </span>
                  <span>{formatRelativeTime(job.completedAt || job.startedAt)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop/Tablet Sync Activity Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/60 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium xl:px-5">Store</th>
                  <th className="px-3 py-2.5 font-medium">Scope</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 text-right font-medium">Records</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium xl:table-cell xl:px-5">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.recentSyncJobs || []).map((job) => (
                  <tr key={job.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-4 py-3 xl:px-5">
                      <p className="font-medium text-slate-900">{job.storeName}</p>
                      {job.isHistorical && <StatusLabel status="HISTORICAL" />}
                      <p className="mt-0.5 text-[11px] text-slate-400 xl:hidden">
                        {formatRelativeTime(job.completedAt || job.startedAt)}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {job.resource.charAt(0) + job.resource.slice(1).toLowerCase()}
                    </td>
                    <td className="px-3 py-3">
                      <StatusLabel status={job.status} />
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums">
                      {formatNumber(job.recordsSynced)}
                    </td>
                    <td className="hidden px-4 py-3 text-right text-slate-500 whitespace-nowrap xl:table-cell xl:px-5">
                      {formatRelativeTime(job.completedAt || job.startedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Recent Orders */}
      <section className="rounded-xl border border-slate-200 bg-white" aria-label="Recent orders">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent orders</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Latest orders synchronized across your Shopify storefronts
            </p>
          </div>
          <Link
            to="/orders"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
          >
            View all orders
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {/* Mobile Recent Orders Cards */}
        <div className="divide-y divide-slate-100 md:hidden">
          {(data?.recentOrders || []).map((order) => (
            <button
              key={order.id}
              type="button"
              onClick={() => navigate(`/orders?order=${encodeURIComponent(order.id)}`)}
              className="block w-full space-y-2 px-4 py-3.5 text-left text-xs transition-colors hover:bg-slate-50"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-semibold text-teal-800">{order.orderNumber}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(order.totalAmount, order.currency)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                <span className="font-medium text-slate-800">{order.customerName}</span>
                <span className="text-slate-500">{formatDateShort(order.createdAt)}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-3">
                  <StatusLabel status={order.paymentStatus} />
                  <StatusLabel status={order.fulfillmentStatus} />
                </div>
                <span className="truncate text-[11px] text-slate-500">{order.storeName}</span>
              </div>
            </button>
          ))}
        </div>

        {/* Desktop/Tablet Recent Orders Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/60 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium xl:px-5">Order</th>
                <th className="px-3 py-2.5 font-medium">Customer</th>
                <th className="hidden px-3 py-2.5 font-medium xl:table-cell">Store</th>
                <th className="px-3 py-2.5 font-medium">Payment</th>
                <th className="px-3 py-2.5 font-medium">Fulfillment</th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 text-right font-medium xl:px-5">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.recentOrders || []).map((order) => (
                <tr
                  key={order.id}
                  onClick={() => navigate(`/orders?order=${encodeURIComponent(order.id)}`)}
                  className="cursor-pointer transition-colors hover:bg-slate-50"
                >
                  <td className="px-4 py-3 font-mono font-medium text-slate-900 xl:px-5">
                    {order.orderNumber}
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-slate-800">{order.customerName}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 xl:hidden">{order.storeName}</p>
                  </td>
                  <td className="hidden px-3 py-3 text-slate-600 xl:table-cell">
                    {order.storeName}
                  </td>
                  <td className="px-3 py-3">
                    <StatusLabel status={order.paymentStatus} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusLabel status={order.fulfillmentStatus} />
                  </td>
                  <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                    {formatDateShort(order.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums xl:px-5">
                    {formatCurrency(order.totalAmount, order.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConnectShopifyModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        onConnected={() => void reload()}
        onSampleRedirect={(url) => {
          const parsed = new URL(url);
          navigate(`${parsed.pathname}${parsed.search}`);
        }}
      />
    </div>
  );
}
