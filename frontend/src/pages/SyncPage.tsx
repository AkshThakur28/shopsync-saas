import { useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { EmptyState, ErrorState, TableSkeleton } from '../components/DataStates';
import { Modal } from '../components/Modal';
import { StatusLabel } from '../components/StatusLabel';
import {
  ResourceSyncButton,
  SyncAllButton,
  SyncUnavailableNotice,
} from '../components/SyncControls';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { storesService } from '../services/stores.service';
import { syncService } from '../services/sync.service';
import type { SyncJob, SyncResourceType } from '../types';
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatRelativeTime,
} from '../utils/format';
import { storeLabel } from '../utils/stores';
import { canSyncStore, getSyncAvailability } from '../utils/syncAvailability';

export function SyncPage() {
  const { user, dataMode, setDataMode } = useAuth();
  const { addToast } = useToast();

  const [selectedStoreId, setSelectedStoreId] = useState('ALL');
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null);
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const canClearHistory = user?.role === 'OWNER' || user?.role === 'ADMIN';
  const canSync = user?.role === 'OWNER' || user?.role === 'ADMIN';

  const {
    data: stores,
    error: storesError,
    reload: reloadStores,
  } = useAsyncData(() => storesService.listStores(dataMode), [dataMode]);
  const { data, isLoading, error, reload } = useAsyncData(
    () => syncService.getSyncOverview(dataMode, selectedStoreId),
    [dataMode, selectedStoreId]
  );

  // If the store list cannot be loaded its state is unknown: leave the controls to the
  // backend, which validates every request.
  const storesUnknown = Boolean(storesError) && !stores;
  const syncAvailability = storesUnknown
    ? { available: true, message: null }
    : getSyncAvailability(stores, selectedStoreId);
  const canRetryJob = (job: SyncJob) => storesUnknown || canSyncStore(stores, job.storeId);

  // A store may be connected or disconnected in another tab.
  useEffect(() => {
    const onFocus = () => void reloadStores();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reloadStores]);

  // Live runs finish in the background, so refresh while any is still running.
  const hasRunningJob = dataMode === 'api' && Boolean(data?.history.some((j) => j.status === 'RUNNING'));
  useEffect(() => {
    if (!hasRunningJob) return;
    const timer = window.setInterval(() => void reload(), 3000);
    return () => window.clearInterval(timer);
  }, [hasRunningJob, reload]);

  const handleClearHistory = async () => {
    setIsClearing(true);
    try {
      const res = await syncService.clearHistory(dataMode);
      await reload();
      setShowClearModal(false);
      addToast({
        variant: 'success',
        title: 'Sync history cleared',
        description:
          res.deleted_count > 0
            ? `Successfully cleared ${res.deleted_count} sync log record${
                res.deleted_count === 1 ? '' : 's'
              }.`
            : 'Synchronization history is now empty.',
      });
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Unable to clear history',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setIsClearing(false);
    }
  };

  const runSync = async (resource: SyncResourceType, storeId?: string) => {
    const key = `${storeId || 'ALL'}_${resource}`;
    setActiveActionKey(key);
    try {
      const job = await syncService.triggerSync(
        { storeId: storeId === 'ALL' ? undefined : storeId, resource },
        dataMode
      );
      await reload();
      addToast({
        variant: 'info',
        title: 'Synchronization triggered',
        description: `Job ${job.id} started for ${resource.toLowerCase()}.`,
      });

      if (dataMode === 'sample') {
        window.setTimeout(async () => {
          syncService.completeSampleSyncJob(job.id);
          await reload();
          setActiveActionKey(null);
          addToast({
            variant: 'success',
            title: 'Synchronization completed',
            description: `Job ${job.id} finished with zero errors.`,
          });
        }, 900);
      } else {
        setActiveActionKey(null);
      }
    } catch (err) {
      setActiveActionKey(null);
      void reloadStores();
      addToast({
        variant: 'error',
        title: 'Unable to trigger sync',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    }
  };

  const handleRetryJob = async (job: SyncJob) => {
    setActiveActionKey(`retry_${job.id}`);
    try {
      const nextJob = await syncService.retrySyncJob(job.id, dataMode);
      await reload();
      addToast({
        variant: 'info',
        title: `Retrying ${job.storeName}`,
        description: `Queued replacement job ${nextJob.id}.`,
      });

      if (dataMode === 'sample') {
        window.setTimeout(async () => {
          syncService.completeSampleSyncJob(nextJob.id);
          await reload();
          setActiveActionKey(null);
          addToast({
            variant: 'success',
            title: 'Retry succeeded',
            description: `${job.storeName} is back in sync.`,
          });
        }, 900);
      } else {
        setActiveActionKey(null);
      }
    } catch (err) {
      setActiveActionKey(null);
      void reloadStores();
      addToast({
        variant: 'error',
        title: 'Retry failed',
        description: err instanceof Error ? err.message : 'Unable to retry sync job.',
      });
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col justify-between gap-3.5 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Synchronization
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Monitor Shopify GraphQL sync pipelines across products, orders, and customers.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
          <select
            value={selectedStoreId}
            onChange={(e) => setSelectedStoreId(e.target.value)}
            aria-label="Scope synchronization to store"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none sm:w-auto sm:py-2"
          >
            <option value="ALL">All connected stores</option>
            {(stores || []).map((store) => (
              <option key={store.id} value={store.id}>
                {storeLabel(store)}
              </option>
            ))}
          </select>

          {canSync && (
            <SyncAllButton
              label={selectedStoreId === 'ALL' ? 'Sync all stores' : 'Sync selected store'}
              available={syncAvailability.available}
              busy={activeActionKey !== null}
              spinning={activeActionKey !== null}
              onClick={() => runSync('ALL', selectedStoreId)}
            />
          )}
        </div>
      </div>

      {canSync && <SyncUnavailableNotice message={syncAvailability.message} />}

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            void reloadStores();
            void reload();
          }}
          onSwitchToSample={dataMode === 'api' ? () => setDataMode('sample') : undefined}
        />
      ) : (
        <>
          {/* Resource Sync Status Strip */}
          <section
            aria-label="Resource synchronization summary"
            className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white md:grid-cols-3 md:divide-x md:divide-y-0"
          >
            {(data?.resources || []).map((res) => {
              const label = res.resource.charAt(0) + res.resource.slice(1).toLowerCase();
              const btnKey = `${selectedStoreId}_${res.resource}`;
              const isRunning = activeActionKey === btnKey || res.status === 'RUNNING';
              return (
                <div key={res.resource} className="flex flex-col justify-between p-4 sm:p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">{label}</h2>
                      <StatusLabel status={res.status} />
                    </div>
                    <p className="mt-3 font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {formatNumber(res.recordsSynced)}
                      <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
                        records in last run
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Last sync: {formatRelativeTime(res.lastSyncedAt)}
                    </p>
                    {res.errorMessage && (
                      <p className="mt-2 text-xs text-red-700">{res.errorMessage}</p>
                    )}
                  </div>

                  {canSync && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <ResourceSyncButton
                        label={`Sync ${label.toLowerCase()}`}
                        available={syncAvailability.available}
                        busy={activeActionKey !== null}
                        spinning={isRunning}
                        onClick={() => runSync(res.resource, selectedStoreId)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* Sync History Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Synchronization history</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Audit log of synchronization runs with error details and retry actions.
                </p>
              </div>

              {canClearHistory && data && data.history.length > 0 && (
                <button
                  type="button"
                  disabled={activeActionKey !== null || isClearing}
                  onClick={() => setShowClearModal(true)}
                  className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-red-700 disabled:opacity-50 sm:self-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear history
                </button>
              )}
            </div>

            {isLoading && !data ? (
              <TableSkeleton rows={5} columns={7} />
            ) : !data || data.history.length === 0 ? (
              <EmptyState
                icon={<RefreshCw className="h-5 w-5" />}
                title="No synchronization runs recorded"
                description="Run a manual sync to pull products, orders, and customers from your connected stores."
                actionLabel={canSync && syncAvailability.available ? 'Run first sync' : undefined}
                onAction={
                  canSync && syncAvailability.available
                    ? () => runSync('ALL', selectedStoreId)
                    : undefined
                }
              />
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="divide-y divide-slate-100 md:hidden">
                  {data.history.map((job) => (
                    <div key={job.id} className="space-y-3 p-4 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">{job.storeName}</p>
                          {job.isHistorical && <StatusLabel status="HISTORICAL" />}
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {job.id} · {job.triggeredBy}
                          </p>
                        </div>
                        <div className="shrink-0">
                          <StatusLabel status={job.status} />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-[11px]">
                        <div>
                          <p className="text-slate-500">Resource</p>
                          <p className="mt-0.5 font-medium text-slate-800">
                            {job.resource.charAt(0) + job.resource.slice(1).toLowerCase()}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Records</p>
                          <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                            {formatNumber(job.recordsSynced)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Duration</p>
                          <p className="mt-0.5 font-mono text-slate-700 tabular-nums">
                            {formatDuration(job.durationSeconds)}
                          </p>
                        </div>
                      </div>

                      {job.errorMessage && (
                        <p className="rounded border border-red-100 bg-red-50/60 px-2.5 py-2 text-[11px] text-red-800">
                          {job.errorMessage}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-500">
                          {formatDateTime(job.startedAt)}
                        </span>
                        {job.retryable && canSync && (
                          <button
                            type="button"
                            disabled={activeActionKey !== null || !canRetryJob(job)}
                            onClick={() => handleRetryJob(job)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tablet & Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                      <tr>
                        <th className="px-4 py-3 font-medium xl:px-5">Job / Store</th>
                        <th className="px-3 py-3 font-medium">Resource</th>
                        <th className="px-3 py-3 font-medium">Status</th>
                        <th className="px-3 py-3 text-right font-medium">Records</th>
                        <th className="hidden px-3 py-3 text-right font-medium xl:table-cell">
                          Duration
                        </th>
                        <th className="hidden px-3 py-3 font-medium xl:table-cell">Started</th>
                        <th className="px-4 py-3 text-right font-medium xl:px-5">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.history.map((job) => (
                        <tr key={job.id} className="transition-colors hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 align-top xl:px-5">
                            <p className="font-medium text-slate-900">{job.storeName}</p>
                            {job.isHistorical && <StatusLabel status="HISTORICAL" />}
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {job.id} · {job.triggeredBy}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 xl:hidden">
                              {formatDateTime(job.startedAt)} · {formatDuration(job.durationSeconds)}
                            </p>
                            {job.errorMessage && (
                              <p className="mt-1.5 max-w-md rounded border border-red-100 bg-red-50/60 px-2.5 py-1.5 text-[11px] text-red-800">
                                {job.errorMessage}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 align-top text-slate-700">
                            {job.resource.charAt(0) + job.resource.slice(1).toLowerCase()}
                          </td>
                          <td className="px-3 py-3.5 align-top">
                            <StatusLabel status={job.status} />
                          </td>
                          <td className="px-3 py-3.5 text-right align-top font-mono text-slate-800 tabular-nums">
                            {formatNumber(job.recordsSynced)}
                          </td>
                          <td className="hidden px-3 py-3.5 text-right align-top font-mono text-slate-600 tabular-nums xl:table-cell">
                            {formatDuration(job.durationSeconds)}
                          </td>
                          <td className="hidden px-3 py-3.5 align-top text-slate-600 whitespace-nowrap xl:table-cell">
                            {formatDateTime(job.startedAt)}
                          </td>
                          <td className="px-4 py-3.5 text-right align-top xl:px-5">
                            {job.retryable && canSync ? (
                              <button
                                type="button"
                                disabled={activeActionKey !== null || !canRetryJob(job)}
                                onClick={() => handleRetryJob(job)}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                Retry
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Clear History Confirmation Modal */}
      <Modal
        open={showClearModal}
        onClose={() => !isClearing && setShowClearModal(false)}
        title="Clear synchronization history?"
        description="Permanently delete all audit log records of past synchronization runs."
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Are you sure you want to clear your synchronization history? This will delete all past
            sync run logs and error records for this organization.
          </p>
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
            <strong>Important:</strong> Your synchronized products, orders, customers, and
            connected Shopify stores will <strong>not</strong> be deleted or modified. Only
            execution audit logs will be removed.
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={isClearing}
              onClick={() => setShowClearModal(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isClearing}
              onClick={handleClearHistory}
              className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              {isClearing ? 'Clearing history...' : 'Clear history'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
