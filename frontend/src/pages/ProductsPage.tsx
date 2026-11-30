import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Package, Search } from 'lucide-react';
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
import { productsService } from '../services/products.service';
import { storesService } from '../services/stores.service';
import type { Product, ProductStatus } from '../types';
import { formatDateTime, formatMoney, formatNumber } from '../utils/format';
import { storeLabel, withStoreName } from '../utils/stores';

const STATUS_TABS: { value: ProductStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ARCHIVED', label: 'Archived' },
];

export function ProductsPage() {
  const { dataMode, setDataMode } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [status, setStatus] = useState<ProductStatus | 'ALL'>('ALL');
  const [storeId, setStoreId] = useState('ALL');
  const [page, setPage] = useState(1);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearch(q);
      setPage(1);
    }
  }, [searchParams]);

  // Open detail drawer if navigated with ?product=<id>
  useEffect(() => {
    const productParam = searchParams.get('product');
    if (!productParam) return;
    let active = true;
    productsService.getProduct(productParam, dataMode).then((found) => {
      if (active && found) setActiveProduct(found);
    });
    return () => {
      active = false;
    };
  }, [searchParams, dataMode]);

  const closeProductDrawer = () => {
    setActiveProduct(null);
    if (searchParams.has('product')) {
      const next = new URLSearchParams(searchParams);
      next.delete('product');
      setSearchParams(next, { replace: true });
    }
  };

  const { data: stores } = useAsyncData(() => storesService.listStores(dataMode), [dataMode]);

  const { data, isLoading, error, reload } = useAsyncData(
    () =>
      productsService.listProducts(
        { search, status, storeId, page, pageSize: 8 },
        dataMode
      ),
    [search, status, storeId, page, dataMode]
  );

  const products = (data?.items || []).map((product) => withStoreName(product, stores));
  const shownProduct = activeProduct ? withStoreName(activeProduct, stores) : null;

  const resetFilters = () => {
    setSearch('');
    setStatus('ALL');
    setStoreId('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Products</h1>
          <p className="mt-1 text-sm text-slate-500">
            Synchronized product catalog, pricing, and inventory counts across your Shopify stores.
          </p>
        </div>
        {data && (
          <p className="font-mono text-xs text-slate-500 tabular-nums">
            {formatNumber(data.total)} synchronized items
          </p>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <div className="relative w-full sm:min-w-[200px] sm:max-w-xs sm:flex-1">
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
              aria-label="Search products"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={storeId}
            onChange={(e) => {
              setStoreId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by store"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none sm:w-auto"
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
          aria-label="Filter by product status"
          className="grid w-full grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:items-center"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setStatus(tab.value);
                setPage(1);
              }}
              className={`rounded-md px-2 py-1.5 text-center text-xs font-medium transition-colors whitespace-nowrap sm:px-3 ${
                status === tab.value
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
            <TableSkeleton rows={6} columns={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title="No matching products"
              description="No synchronized products match your current search or filters."
              actionLabel={search || status !== 'ALL' || storeId !== 'ALL' ? 'Reset filters' : undefined}
              onAction={resetFilters}
            />
          ) : (
            <>
              {/* Mobile Product Cards */}
              <div className="divide-y divide-slate-100 md:hidden">
                {products.map((product) => (
                  <div
                    key={product.id}
                    onClick={() => setActiveProduct(product)}
                    className="cursor-pointer space-y-3 p-4 text-xs transition-colors hover:bg-slate-50/70"
                  >
                    <div className="flex items-start gap-3">
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.title}
                          referrerPolicy="no-referrer"
                          className="h-12 w-12 shrink-0 rounded-md border border-slate-200 bg-slate-100 object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                          <Package className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-slate-900 leading-snug">{product.title}</p>
                          <p className="shrink-0 font-mono font-semibold text-slate-900 tabular-nums">
                            {formatMoney(product.price, product.currency)}
                          </p>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {product.vendor}
                          {product.sku ? ` · ${product.sku}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <div className="flex items-center gap-3">
                        <StatusLabel status={product.status} />
                        <span className="font-mono tabular-nums">
                          {product.inventoryQuantity === null ? (
                            <span className="text-slate-400">—</span>
                          ) : product.inventoryQuantity === 0 ? (
                            <span className="text-red-700">0 in stock</span>
                          ) : product.inventoryQuantity <= 10 ? (
                            <span className="text-amber-700">
                              {formatNumber(product.inventoryQuantity)} low
                            </span>
                          ) : (
                            <span className="text-slate-600">
                              {formatNumber(product.inventoryQuantity)} in stock
                            </span>
                          )}
                        </span>
                      </div>
                      <span className="truncate text-[11px] text-slate-500">
                        {product.storeName}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium xl:px-5">Product</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">SKU</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">Vendor</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 text-right font-medium">Price</th>
                      <th className="px-3 py-3 text-right font-medium">Inventory</th>
                      <th className="px-4 py-3 font-medium xl:px-5">Store</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {products.map((product) => (
                      <tr
                        key={product.id}
                        onClick={() => setActiveProduct(product)}
                        className="cursor-pointer transition-colors hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-3 xl:px-5">
                          <div className="flex items-center gap-3">
                            {product.imageUrl ? (
                              <img
                                src={product.imageUrl}
                                alt={product.title}
                                referrerPolicy="no-referrer"
                                className="h-10 w-10 shrink-0 rounded-md border border-slate-200 bg-slate-100 object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                                <Package className="h-4 w-4" aria-hidden="true" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900">{product.title}</p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                <span className="xl:hidden">
                                  {product.vendor}
                                  {product.sku ? ` · ${product.sku}` : ''}
                                </span>
                                <span className="hidden xl:inline">{product.category}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="hidden px-3 py-3 font-mono text-slate-600 xl:table-cell">
                          {product.sku || '—'}
                        </td>
                        <td className="hidden px-3 py-3 text-slate-700 xl:table-cell">
                          {product.vendor}
                        </td>
                        <td className="px-3 py-3">
                          <StatusLabel status={product.status} />
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                          {formatMoney(product.price, product.currency)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {product.inventoryQuantity === null ? (
                            <span className="text-slate-400">—</span>
                          ) : product.inventoryQuantity === 0 ? (
                            <span className="text-red-700">0 in stock</span>
                          ) : product.inventoryQuantity <= 10 ? (
                            <span className="text-amber-700">
                              {formatNumber(product.inventoryQuantity)} low
                            </span>
                          ) : (
                            <span className="text-slate-700">
                              {formatNumber(product.inventoryQuantity)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 xl:px-5 xl:whitespace-nowrap">
                          {product.storeName}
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

      {/* Product Detail Slide-Over */}
      <SlideOver
        open={Boolean(shownProduct)}
        onClose={closeProductDrawer}
        title={shownProduct ? shownProduct.title : 'Product Details'}
        subtitle={
          shownProduct
            ? `${shownProduct.storeName} · Synced ${formatDateTime(shownProduct.updatedAt)}`
            : undefined
        }
      >
        {shownProduct && (
          <div className="space-y-6">
            {/* Header Thumbnail & Status */}
            <div className="flex items-start gap-4 border-b border-slate-100 pb-5">
              {shownProduct.imageUrl ? (
                <img
                  src={shownProduct.imageUrl}
                  alt={shownProduct.title}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 shrink-0 rounded-lg border border-slate-200 bg-slate-100 object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                  <Package className="h-8 w-8" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusLabel status={shownProduct.status} />
                  {shownProduct.category && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {shownProduct.category}
                    </span>
                  )}
                </div>
                <h3 className="mt-2 text-sm font-semibold text-slate-900 leading-snug">
                  {shownProduct.title}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  By <span className="font-medium text-slate-700">{shownProduct.vendor}</span>
                </p>
              </div>
            </div>

            {/* Key Specs Grid */}
            <div className="grid grid-cols-2 gap-4 border-b border-slate-100 pb-5 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Price</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatMoney(shownProduct.price, shownProduct.currency)}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Inventory</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {shownProduct.inventoryQuantity === null ? (
                    <span className="text-slate-400">—</span>
                  ) : shownProduct.inventoryQuantity === 0 ? (
                    <span className="text-red-700">0 in stock</span>
                  ) : shownProduct.inventoryQuantity <= 10 ? (
                    <span className="text-amber-700">
                      {formatNumber(shownProduct.inventoryQuantity)} low
                    </span>
                  ) : (
                    <span className="text-slate-800">
                      {formatNumber(shownProduct.inventoryQuantity)} in stock
                    </span>
                  )}
                </p>
              </div>

              <div className="col-span-2 rounded-lg bg-slate-50 p-3 sm:col-span-1">
                <p className="text-[11px] font-medium text-slate-500">Total Variants</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(shownProduct.variantsCount || 1)}
                </p>
              </div>
            </div>

            {/* Description (if available) */}
            {shownProduct.description && (
              <div className="space-y-1.5 border-b border-slate-100 pb-5 text-xs">
                <h4 className="font-semibold text-slate-900">Description</h4>
                <p className="line-clamp-4 text-xs leading-relaxed text-slate-600">
                  {shownProduct.description}
                </p>
              </div>
            )}

            {/* Catalog Identifiers */}
            <div className="space-y-3 border-b border-slate-100 pb-5 text-xs">
              <h4 className="font-semibold text-slate-900">Catalog Identifiers</h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] text-slate-500">Handle / SKU</p>
                  <p className="mt-0.5 font-mono text-xs text-slate-800">
                    {shownProduct.sku || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Shopify Product ID</p>
                  <p className="mt-0.5 break-all font-mono text-[11px] text-slate-800">
                    {shownProduct.shopifyProductId}
                  </p>
                </div>
              </div>
            </div>

            {/* Store & Sync Metadata */}
            <div className="space-y-3 text-xs">
              <h4 className="font-semibold text-slate-900">Store & Synchronization</h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] text-slate-500">Connected Store</p>
                  <p className="mt-0.5 font-medium text-slate-800">{shownProduct.storeName}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Last Synced</p>
                  <p className="mt-0.5 text-slate-800">
                    {formatDateTime(shownProduct.updatedAt)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}
