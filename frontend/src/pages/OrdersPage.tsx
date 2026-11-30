import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ShoppingCart } from 'lucide-react';
import {
  DisconnectedStoreNotice,
  EmptyState,
  ErrorState,
  TableSkeleton,
} from '../components/DataStates';
import { SlideOver } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { StatusLabel } from '../components/StatusLabel';
import { useAuth } from '../context/AuthContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { ordersService } from '../services/orders.service';
import { storesService } from '../services/stores.service';
import type { Order, OrderFulfillmentStatus, OrderPaymentStatus } from '../types';
import { formatCurrency, formatDateTime, formatNumber } from '../utils/format';
import { storeLabel, withStoreName } from '../utils/stores';

export function OrdersPage() {
  const { dataMode, setDataMode } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [paymentStatus, setPaymentStatus] = useState<OrderPaymentStatus | 'ALL'>('ALL');
  const [fulfillmentStatus, setFulfillmentStatus] = useState<OrderFulfillmentStatus | 'ALL'>('ALL');
  const [storeId, setStoreId] = useState('ALL');
  const [page, setPage] = useState(1);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearch(q);
      setPage(1);
    }
  }, [searchParams]);

  const { data: stores } = useAsyncData(() => storesService.listStores(dataMode), [dataMode]);

  const { data, isLoading, error, reload } = useAsyncData(
    () =>
      ordersService.listOrders(
        { search, paymentStatus, fulfillmentStatus, storeId, page, pageSize: 8 },
        dataMode
      ),
    [search, paymentStatus, fulfillmentStatus, storeId, page, dataMode]
  );

  // Open detail drawer if navigated with ?order=<id>
  useEffect(() => {
    const orderParam = searchParams.get('order');
    if (!orderParam) return;
    let active = true;
    ordersService.getOrder(orderParam, dataMode).then((found) => {
      if (active && found) setActiveOrder(found);
    });
    return () => {
      active = false;
    };
  }, [searchParams, dataMode]);

  const orders = (data?.items || []).map((order) => withStoreName(order, stores));
  const shownOrder = activeOrder ? withStoreName(activeOrder, stores) : null;

  const closeOrderDrawer = () => {
    setActiveOrder(null);
    if (searchParams.has('order')) {
      const next = new URLSearchParams(searchParams);
      next.delete('order');
      setSearchParams(next, { replace: true });
    }
  };

  const resetFilters = () => {
    setSearch('');
    setPaymentStatus('ALL');
    setFulfillmentStatus('ALL');
    setStoreId('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Orders</h1>
          <p className="mt-1 text-sm text-slate-500">
            Track order payment and fulfillment status across connected storefronts.
          </p>
        </div>
        {data && (
          <p className="font-mono text-xs text-slate-500 tabular-nums">
            {formatNumber(data.total)} orders
          </p>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 sm:gap-3 sm:p-4 lg:flex lg:flex-wrap lg:items-center">
        <div className="relative sm:col-span-2 lg:min-w-[220px] lg:max-w-xs lg:flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search..."
            aria-label="Search orders"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={paymentStatus}
          onChange={(e) => {
            setPaymentStatus(e.target.value as OrderPaymentStatus | 'ALL');
            setPage(1);
          }}
          aria-label="Filter by payment status"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none lg:w-auto"
        >
          <option value="ALL">All payment statuses</option>
          <option value="PAID">Paid</option>
          <option value="PENDING">Pending</option>
          <option value="AUTHORIZED">Authorized</option>
          <option value="PARTIALLY_PAID">Partially paid</option>
          <option value="PARTIALLY_REFUNDED">Partially refunded</option>
          <option value="REFUNDED">Refunded</option>
          <option value="VOIDED">Voided</option>
        </select>

        <select
          value={fulfillmentStatus}
          onChange={(e) => {
            setFulfillmentStatus(e.target.value as OrderFulfillmentStatus | 'ALL');
            setPage(1);
          }}
          aria-label="Filter by fulfillment status"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none lg:w-auto"
        >
          <option value="ALL">All fulfillment statuses</option>
          <option value="FULFILLED">Fulfilled</option>
          <option value="UNFULFILLED">Unfulfilled</option>
          <option value="PARTIAL">Partial</option>
          {/* Not a Shopify fulfillment status: sample data only */}
          {dataMode === 'sample' && <option value="CANCELLED">Cancelled</option>}
        </select>

        <select
          value={storeId}
          onChange={(e) => {
            setStoreId(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by store"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none sm:col-span-2 lg:w-auto"
        >
          <option value="ALL">All connected stores</option>
          {(stores || []).map((s) => (
            <option key={s.id} value={s.id}>
              {storeLabel(s)}
            </option>
          ))}
        </select>
      </div>

      <DisconnectedStoreNotice stores={stores} storeId={storeId} />

      {error ? (
        <ErrorState
          message={error}
          onRetry={reload}
          onSwitchToSample={dataMode === 'api' ? () => setDataMode('sample') : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {isLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<ShoppingCart className="h-5 w-5" />}
              title="No matching orders"
              description="Adjust your search query or filters to view synchronized Shopify orders."
              actionLabel="Reset filters"
              onAction={resetFilters}
            />
          ) : (
            <>
              {/* Mobile Order Cards */}
              <div className="divide-y divide-slate-100 md:hidden">
                {orders.map((order) => (
                  <div key={order.id} className="space-y-2.5 p-4 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveOrder(order)}
                        className="font-mono text-sm font-semibold text-teal-800 underline-offset-2 hover:underline"
                      >
                        {order.orderNumber}
                      </button>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(order.totalAmount, order.currency)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{order.customerName}</p>
                        <p className="truncate text-[11px] text-slate-500">{order.customerEmail}</p>
                      </div>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(order.createdAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <StatusLabel status={order.paymentStatus} />
                        <StatusLabel status={order.fulfillmentStatus} />
                      </div>
                      <span className="truncate text-[11px] text-slate-500">{order.storeName}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium xl:px-5">Order</th>
                      <th className="px-3 py-3 font-medium">Customer</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">Date</th>
                      <th className="px-3 py-3 text-right font-medium">Total</th>
                      <th className="px-3 py-3 font-medium">Payment</th>
                      <th className="px-3 py-3 font-medium">Fulfillment</th>
                      <th className="hidden px-4 py-3 font-medium xl:table-cell xl:px-5">Store</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.map((order) => (
                      <tr key={order.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-4 py-3.5 xl:px-5">
                          <button
                            type="button"
                            onClick={() => setActiveOrder(order)}
                            className="font-mono font-semibold text-teal-800 underline-offset-2 hover:underline"
                          >
                            {order.orderNumber}
                          </button>
                          <p className="mt-0.5 text-[11px] text-slate-400 xl:hidden">
                            {formatDateTime(order.createdAt)}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="font-medium text-slate-900">{order.customerName}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="hidden xl:inline">{order.customerEmail}</span>
                            <span className="xl:hidden">{order.storeName}</span>
                          </p>
                        </td>
                        <td className="hidden px-3 py-3.5 text-slate-600 whitespace-nowrap xl:table-cell">
                          {formatDateTime(order.createdAt)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                          {formatCurrency(order.totalAmount, order.currency)}
                        </td>
                        <td className="px-3 py-3.5">
                          <StatusLabel status={order.paymentStatus} />
                        </td>
                        <td className="px-3 py-3.5">
                          <StatusLabel status={order.fulfillmentStatus} />
                        </td>
                        <td className="hidden px-4 py-3.5 text-slate-600 whitespace-nowrap xl:table-cell xl:px-5">
                          {order.storeName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                totalPages={data.totalPages}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      )}

      {/* Order Detail Slide-Over */}
      <SlideOver
        open={Boolean(shownOrder)}
        onClose={closeOrderDrawer}
        title={shownOrder ? `Order ${shownOrder.orderNumber}` : 'Order Details'}
        subtitle={
          shownOrder
            ? `${shownOrder.storeName} · Placed ${formatDateTime(shownOrder.createdAt)}`
            : undefined
        }
      >
        {shownOrder && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-6 border-b border-slate-100 pb-4">
              <div>
                <p className="text-[11px] text-slate-500">Payment status</p>
                <div className="mt-1">
                  <StatusLabel status={shownOrder.paymentStatus} />
                </div>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Fulfillment status</p>
                <div className="mt-1">
                  <StatusLabel status={shownOrder.fulfillmentStatus} />
                </div>
              </div>
            </div>

            <div className="grid gap-4 border-b border-slate-100 pb-5 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">Customer</h3>
                <p className="mt-1 text-sm text-slate-800">{shownOrder.customerName}</p>
                <p className="text-xs text-slate-500">{shownOrder.customerEmail}</p>
              </div>
              {shownOrder.shippingAddress && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Shipping address</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {shownOrder.shippingAddress.line1}
                    <br />
                    {shownOrder.shippingAddress.city}, {shownOrder.shippingAddress.region}{' '}
                    {shownOrder.shippingAddress.postalCode}
                    <br />
                    {shownOrder.shippingAddress.country}
                  </p>
                </div>
              )}
            </div>

            {shownOrder.lineItems.length === 0 ? (
              <div className="text-xs">
                <div className="flex justify-between text-sm font-semibold text-slate-900">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(shownOrder.totalAmount, shownOrder.currency)}
                  </span>
                </div>
                <p className="mt-2 text-slate-500">
                  Line items, shipping and tax are not part of the synchronized data.
                </p>
              </div>
            ) : (
              <div>
                <h3 className="text-xs font-semibold text-slate-900">Line items</h3>
                <div className="mt-3 divide-y divide-slate-100 border-t border-b border-slate-100">
                  {shownOrder.lineItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{item.title}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {item.sku || 'No SKU'} · Qty {item.quantity} ×{' '}
                          {formatCurrency(item.unitPrice, shownOrder.currency)}
                        </p>
                      </div>
                      <p className="shrink-0 font-mono font-medium text-slate-900 tabular-nums">
                        {formatCurrency(item.totalPrice, shownOrder.currency)}
                      </p>
                    </div>
                  ))}
                </div>

                <dl className="mt-4 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <dt>Subtotal</dt>
                    <dd className="font-mono tabular-nums">
                      {formatCurrency(shownOrder.subtotal, shownOrder.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>Shipping</dt>
                    <dd className="font-mono tabular-nums">
                      {formatCurrency(shownOrder.shippingTotal, shownOrder.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>Estimated tax</dt>
                    <dd className="font-mono tabular-nums">
                      {formatCurrency(shownOrder.taxTotal, shownOrder.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold text-slate-900">
                    <dt>Total</dt>
                    <dd className="font-mono tabular-nums">
                      {formatCurrency(shownOrder.totalAmount, shownOrder.currency)}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {shownOrder.notes && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <h3 className="text-xs font-semibold text-slate-900">Order notes</h3>
                <p className="mt-1 text-xs text-slate-600">{shownOrder.notes}</p>
              </div>
            )}
          </div>
        )}
      </SlideOver>
    </div>
  );
}
