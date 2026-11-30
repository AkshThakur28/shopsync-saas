import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { ConnectShopifyModal } from '../components/ConnectShopifyModal';
import { EmptyState, ErrorState, TableSkeleton } from '../components/DataStates';
import { Modal } from '../components/Modal';
import { StatusLabel } from '../components/StatusLabel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { storesService } from '../services/stores.service';
import { syncService } from '../services/sync.service';
import type { ShopifyStore } from '../types';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/format';
import { getRoleCapabilities } from '../utils/permissions';

export function StoresPage() {
  const { user, dataMode, setDataMode } = useAuth();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const capabilities = getRoleCapabilities(user?.role || 'MEMBER');
  const [connectOpen, setConnectOpen] = useState(false);
  const [selectedStore, setSelectedStore] = useState<ShopifyStore | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<ShopifyStore | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [syncingStoreId, setSyncingStoreId] = useState<string | null>(null);
  const [oauthBanner, setOauthBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const { data: stores, isLoading, error, reload } = useAsyncData(
    () => storesService.listStores(dataMode),
    [dataMode]
  );

  // Handle OAuth return callback parameters (?shopify_status=connected|error&shop=...)
  useEffect(() => {
    const status = searchParams.get('shopify_status');
    const shop = searchParams.get('shop');
    const errMsg = searchParams.get('error_description');

    if (!status) return;

    if (status === 'connected' && shop) {
      if (dataMode === 'sample') {
        storesService.completeSampleOAuthCallback(shop);
      }
      setOauthBanner({
        type: 'success',
        message:
          dataMode === 'sample'
            ? `Sample OAuth callback completed for ${shop}. Added as a preview store.`
            : `${shop} was connected via Shopify OAuth. Run a sync to import its data.`,
      });
      void reload();
    } else if (status === 'error') {
      setOauthBanner({
        type: 'error',
        message:
          errMsg ||
          'Shopify authorization did not complete. Please verify permissions and try again.',
      });
    }

    const next = new URLSearchParams(searchParams);
    next.delete('shopify_status');
    next.delete('shop');
    next.delete('state');
    next.delete('error_description');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, dataMode, reload]);

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    setIsDisconnecting(true);
    try {
      await storesService.disconnectStore(disconnectTarget.id, dataMode);
      addToast({
        variant: 'info',
        title: 'Store disconnected',
        description: `${disconnectTarget.name} is disconnected and its stored credentials were deleted.`,
      });
      setDisconnectTarget(null);
      if (selectedStore?.id === disconnectTarget.id) {
        setSelectedStore(null);
      }
      await reload();
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Unable to disconnect store',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleSyncStore = async (store: ShopifyStore) => {
    setSyncingStoreId(store.id);
    try {
      const job = await syncService.triggerSync({ storeId: store.id, resource: 'ALL' }, dataMode);
      await reload();
      addToast({
        variant: 'info',
        title: `Sync started for ${store.name}`,
        description: `Job ${job.id} queued via Shopify Admin GraphQL API.`,
      });
      if (dataMode === 'sample') {
        window.setTimeout(async () => {
          syncService.completeSampleSyncJob(job.id);
          await reload();
          setSyncingStoreId(null);
          addToast({
            variant: 'success',
            title: 'Store synchronized',
            description: `${store.name} records are now up to date.`,
          });
        }, 850);
      } else {
        setSyncingStoreId(null);
      }
    } catch (err) {
      setSyncingStoreId(null);
      void reload();
      addToast({
        variant: 'error',
        title: 'Sync failed',
        description: err instanceof Error ? err.message : 'Unable to sync store.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Shopify Stores
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Connect storefronts via backend-managed Shopify OAuth and monitor sync status.
          </p>
        </div>

        {capabilities.canConnectStores && (
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:w-auto sm:py-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Connect Shopify
          </button>
        )}
      </div>

      {oauthBanner && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            oauthBanner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : 'border-red-200 bg-red-50/70 text-red-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {oauthBanner.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            )}
            <span>{oauthBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setOauthBanner(null)}
            aria-label="Dismiss banner"
            className="rounded p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error ? (
        <ErrorState
          message={error}
          onRetry={reload}
          onSwitchToSample={dataMode === 'api' ? () => setDataMode('sample') : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : !stores || stores.length === 0 ? (
            <EmptyState
              icon={<StoreIcon className="h-5 w-5" />}
              title="No Shopify stores connected"
              description="Connect your first Shopify storefront to begin syncing products, orders, and customer records into ShopSync."
              actionLabel={capabilities.canConnectStores ? 'Connect Shopify' : undefined}
              onAction={capabilities.canConnectStores ? () => setConnectOpen(true) : undefined}
            />
          ) : (
            <>
              {/* Mobile Store Cards */}
              <div className="divide-y divide-slate-100 md:hidden">
                {stores.map((store) => (
                  <div key={store.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{store.name}</p>
                        <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
                          {store.shopifyDomain}
                        </p>
                      </div>
                      <StatusLabel status={store.status} />
                    </div>

                    {store.errorMessage && (
                      <p className="rounded-md border border-red-100 bg-red-50/70 px-2.5 py-2 text-xs text-red-800">
                        {store.errorMessage}
                      </p>
                    )}

                    <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-2.5 text-xs">
                      <div>
                        <p className="text-[11px] text-slate-500">Products</p>
                        <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                          {formatNumber(store.productsCount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Orders</p>
                        <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                          {formatNumber(store.ordersCount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Last sync</p>
                        <p className="mt-0.5 font-medium text-slate-700">
                          {formatRelativeTime(store.lastSyncedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {capabilities.canTriggerSync && store.status !== 'DISCONNECTED' && (
                        <button
                          type="button"
                          onClick={() => handleSyncStore(store)}
                          disabled={syncingStoreId === store.id}
                          aria-label={`Sync ${store.name}`}
                          className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              syncingStoreId === store.id ? 'animate-spin text-teal-700' : ''
                            }`}
                            aria-hidden="true"
                          />
                          Sync
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedStore(store)}
                        aria-label={`View details for ${store.name}`}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Details
                      </button>
                      {capabilities.canDisconnectStores && store.status !== 'DISCONNECTED' && (
                        <button
                          type="button"
                          onClick={() => setDisconnectTarget(store)}
                          aria-label={`Disconnect ${store.name}`}
                          className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-slate-200 bg-white p-2 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop/Tablet Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium xl:px-5">Store</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="hidden px-3 py-3 font-medium xl:table-cell">
                        Last synchronization
                      </th>
                      <th className="px-3 py-3 text-right font-medium">Products</th>
                      <th className="px-3 py-3 text-right font-medium">Orders</th>
                      <th className="px-4 py-3 text-right font-medium xl:px-5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stores.map((store) => (
                      <tr key={store.id} className="transition-colors hover:bg-slate-50/60">
                        <td className="px-4 py-4 xl:px-5">
                          <p className="font-medium text-slate-900">{store.name}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-500">
                            {store.shopifyDomain}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 xl:hidden">
                            Synced {formatRelativeTime(store.lastSyncedAt)}
                          </p>
                          {store.errorMessage && (
                            <p className="mt-1 max-w-md text-xs text-red-700">{store.errorMessage}</p>
                          )}
                        </td>
                        <td className="px-3 py-4 align-top">
                          <StatusLabel status={store.status} />
                        </td>
                        <td className="hidden px-3 py-4 align-top text-xs text-slate-600 xl:table-cell">
                          <p>{formatRelativeTime(store.lastSyncedAt)}</p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {formatDateTime(store.lastSyncedAt)}
                          </p>
                        </td>
                        <td className="px-3 py-4 text-right align-top font-mono text-xs text-slate-800 tabular-nums">
                          {formatNumber(store.productsCount)}
                        </td>
                        <td className="px-3 py-4 text-right align-top font-mono text-xs text-slate-800 tabular-nums">
                          {formatNumber(store.ordersCount)}
                        </td>
                        <td className="px-4 py-4 text-right align-top xl:px-5">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {capabilities.canTriggerSync && store.status !== 'DISCONNECTED' && (
                              <button
                                type="button"
                                onClick={() => handleSyncStore(store)}
                                disabled={syncingStoreId === store.id}
                                aria-label={`Sync ${store.name}`}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${
                                    syncingStoreId === store.id ? 'animate-spin text-teal-700' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                Sync
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedStore(store)}
                              aria-label={`View details for ${store.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Details
                            </button>
                            {capabilities.canDisconnectStores && store.status !== 'DISCONNECTED' && (
                              <button
                                type="button"
                                onClick={() => setDisconnectTarget(store)}
                                aria-label={`Disconnect ${store.name}`}
                                className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Store Details Modal */}
      <Modal
        open={Boolean(selectedStore)}
        onClose={() => setSelectedStore(null)}
        title={selectedStore?.name || 'Store Details'}
        description={selectedStore?.shopifyDomain}
        maxWidthClass="max-w-xl"
      >
        {selectedStore && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <StatusLabel status={selectedStore.status} />
              <span className="text-xs text-slate-500">
                Installed {formatDateTime(selectedStore.installedAt)}
              </span>
            </div>

            {selectedStore.errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {selectedStore.errorMessage}
              </div>
            )}

            <dl className="grid grid-cols-3 gap-4 border-b border-slate-100 pb-4 text-xs">
              <div>
                <dt className="text-slate-500">Products</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(selectedStore.productsCount)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Orders</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(selectedStore.ordersCount)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Customers</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatNumber(selectedStore.customersCount)}
                </dd>
              </div>
            </dl>

            <dl className="grid grid-cols-2 gap-y-3 text-xs">
              {selectedStore.country && (
                <div>
                  <dt className="text-slate-500">Region & currency</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {selectedStore.country} · {selectedStore.currency}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-slate-500">Admin GraphQL API</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {selectedStore.apiVersion || '—'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">Granted OAuth scopes (stored on backend)</dt>
                <dd className="mt-1 font-mono text-slate-700">
                  {(selectedStore.scopes || ['read_products', 'read_orders', 'read_customers']).join(
                    ' · '
                  )}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between border-t border-slate-100 pt-4">
              {capabilities.canDisconnectStores && selectedStore.status !== 'DISCONNECTED' ? (
                <button
                  type="button"
                  onClick={() => setDisconnectTarget(selectedStore)}
                  className="text-xs font-medium text-red-700 hover:text-red-800"
                >
                  Disconnect store
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStore(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                {capabilities.canTriggerSync && selectedStore.status !== 'DISCONNECTED' && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleSyncStore(selectedStore);
                      setSelectedStore(null);
                    }}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Trigger sync
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Disconnect Confirmation Modal */}
      <Modal
        open={Boolean(disconnectTarget)}
        onClose={() => setDisconnectTarget(null)}
        title="Disconnect Shopify store?"
        description="This stops synchronization for this storefront in ShopSync."
      >
        {disconnectTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Are you sure you want to disconnect{' '}
              <span className="font-semibold text-slate-900">{disconnectTarget.name}</span> (
              <span className="font-mono text-xs">{disconnectTarget.shopifyDomain}</span>)?
              ShopSync deletes its stored access token and stops syncing. Already synchronized
              records are kept. To revoke access in Shopify, also uninstall the app there.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDisconnectTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDisconnecting}
                onClick={handleDisconnect}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
              >
                {isDisconnecting ? 'Disconnecting...' : 'Disconnect store'}
              </button>
            </div>
          </div>
        )}
      </Modal>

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
