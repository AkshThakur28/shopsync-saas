import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import {
  DisconnectedStoreNotice,
  EmptyState,
  ErrorState,
  TableSkeleton,
} from '../components/DataStates';
import { Pagination } from '../components/Pagination';
import { useAuth } from '../context/AuthContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { customersService } from '../services/customers.service';
import { storesService } from '../services/stores.service';
import { storeLabel, withStoreName } from '../utils/stores';
import {
  formatDateShort,
  formatMoney,
  formatNumber,
  formatRelativeTime,
} from '../utils/format';

export function CustomersPage() {
  const { dataMode, setDataMode } = useAuth();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [storeId, setStoreId] = useState('ALL');
  const [segment, setSegment] = useState<'ALL' | 'REPEAT' | 'HIGH_VALUE'>('ALL');
  const [page, setPage] = useState(1);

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
      customersService.listCustomers(
        { search, storeId, minOrders: segment, page, pageSize: 8 },
        dataMode
      ),
    [search, storeId, segment, page, dataMode]
  );

  const customers = (data?.items || []).map((customer) => withStoreName(customer, stores));

  const resetFilters = () => {
    setSearch('');
    setStoreId('ALL');
    setSegment('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end sm:gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Customers</h1>
          <p className="mt-1 text-sm text-slate-500">
            Customer records synchronized from Shopify. Only fields returned by the backend are
            displayed.
          </p>
        </div>
        {data && (
          <p className="font-mono text-xs text-slate-500 tabular-nums">
            {formatNumber(data.total)} customer profiles
          </p>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <div className="relative w-full sm:min-w-[220px] sm:flex-1 sm:max-w-xs">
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
              aria-label="Search customers"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none sm:py-2"
            />
          </div>

          <select
            value={storeId}
            onChange={(e) => {
              setStoreId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter customers by store"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none sm:w-auto sm:py-2"
          >
            <option value="ALL">All connected stores</option>
            {(stores || []).map((s) => (
              <option key={s.id} value={s.id}>
                {storeLabel(s)}
              </option>
            ))}
          </select>
        </div>

        <div
          role="group"
          aria-label="Customer segment filter"
          className="grid w-full grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:items-center sm:self-start lg:self-auto"
        >
          {[
            { value: 'ALL' as const, label: 'All customers' },
            { value: 'REPEAT' as const, label: 'Repeat (3+ orders)' },
            { value: 'HIGH_VALUE' as const, label: 'High spend (1k+)' },
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setSegment(tab.value);
                setPage(1);
              }}
              className={`flex items-center justify-center rounded-md px-2 py-2 text-center text-[11px] font-medium leading-tight transition-colors sm:px-3 sm:py-1.5 sm:text-xs sm:whitespace-nowrap ${
                segment === tab.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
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
            <TableSkeleton rows={6} columns={6} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No matching customers"
              description="No customer records match your current search query or segment filter."
              actionLabel="Reset filters"
              onAction={resetFilters}
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="divide-y divide-slate-100 md:hidden">
                {customers.map((customer) => (
                  <div key={customer.id} className="space-y-2.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{customer.fullName}</p>
                        {customer.location && (
                          <p className="mt-0.5 text-[11px] text-slate-500">{customer.location}</p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatMoney(customer.totalSpent, customer.currency)}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatNumber(customer.totalOrders)} orders
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px] text-slate-600">
                      <p className="break-all text-slate-700">{customer.email}</p>
                      {customer.phone && (
                        <p className="font-mono text-slate-600">{customer.phone}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                      <span>{customer.storeName}</span>
                      <span>
                        {customer.lastActivityAt
                          ? `Active ${formatRelativeTime(customer.lastActivityAt)}`
                          : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablet & Desktop Table View */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium xl:px-5">Customer</th>
                      <th className="px-3 py-3 font-medium">Email</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">Phone</th>
                      <th className="px-3 py-3 text-right font-medium whitespace-nowrap">Total orders</th>
                      <th className="px-4 py-3 text-right font-medium whitespace-nowrap xl:px-3">Total spent</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">Last activity</th>
                      <th className="hidden px-5 py-3 font-medium xl:table-cell">Store</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customers.map((customer) => (
                      <tr key={customer.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-4 py-3.5 xl:px-5">
                          <p className="font-medium text-slate-900">{customer.fullName}</p>
                          {customer.location && (
                            <p className="mt-0.5 text-[11px] text-slate-500">{customer.location}</p>
                          )}
                          <p className="mt-0.5 text-[11px] text-slate-500 xl:hidden">
                            {customer.storeName}
                            {customer.lastActivityAt
                              ? ` · ${formatRelativeTime(customer.lastActivityAt)}`
                              : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-slate-700">
                          <p className="break-all">{customer.email}</p>
                          {customer.phone && (
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 xl:hidden">
                              {customer.phone}
                            </p>
                          )}
                        </td>
                        <td className="hidden px-3 py-3.5 font-mono text-slate-600 xl:table-cell">
                          {customer.phone || '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-slate-800 tabular-nums">
                          {formatNumber(customer.totalOrders)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-medium text-slate-900 tabular-nums xl:px-3">
                          {formatMoney(customer.totalSpent, customer.currency)}
                        </td>
                        <td className="hidden px-3 py-3.5 text-slate-600 whitespace-nowrap xl:table-cell">
                          {customer.lastActivityAt ? (
                            <span title={formatDateShort(customer.lastActivityAt)}>
                              {formatRelativeTime(customer.lastActivityAt)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="hidden px-5 py-3.5 text-slate-600 whitespace-nowrap xl:table-cell">
                          {customer.storeName}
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
    </div>
  );
}
