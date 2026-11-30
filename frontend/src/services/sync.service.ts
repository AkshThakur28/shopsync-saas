import { sampleState } from '../data/sampleData';
import type {
  DataMode,
  SyncJob,
  SyncResourceSummary,
  SyncResourceType,
} from '../types';
import { isRetryable, mapSyncStatus } from '../utils/sync';
import { storeLabel } from '../utils/stores';
import { isStoreConnected } from '../utils/syncAvailability';
import { apiClient } from './api';
import { storesService } from './stores.service';

export interface SyncOverviewResponse {
  resources: SyncResourceSummary[];
  history: SyncJob[];
}

interface BackendSyncStatusResponse {
  sync_id: string;
  store_id: string;
  resource_type: SyncResourceType;
  status: string;
  items_synced: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

interface BackendPaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

function mapBackendSyncStatusToJob(
  s: BackendSyncStatusResponse,
  storeName = 'Shopify Store'
): SyncJob {
  const started = new Date(s.started_at).getTime();
  const completed = s.completed_at ? new Date(s.completed_at).getTime() : null;
  const duration =
    completed && started ? Math.max(1, Math.round((completed - started) / 1000)) : null;
  const status = mapSyncStatus(s.status);

  return {
    id: s.sync_id,
    storeId: s.store_id,
    storeName,
    resource: s.resource_type,
    status,
    startedAt: s.started_at,
    completedAt: s.completed_at,
    recordsSynced: s.items_synced || 0,
    durationSeconds: duration,
    triggeredBy: 'Manual Trigger',
    errorMessage: s.error_message,
    retryable: isRetryable(status),
  };
}

export const syncService = {
  async getSyncOverview(mode: DataMode, storeId?: string): Promise<SyncOverviewResponse> {
    if (mode === 'sample') {
      const history =
        storeId && storeId !== 'ALL'
          ? sampleState.syncJobs.filter((j) => j.storeId === storeId)
          : [...sampleState.syncJobs];

      const latestFor = (res: 'PRODUCTS' | 'ORDERS' | 'CUSTOMERS'): SyncResourceSummary => {
        const specificMatch = history.find((j) => j.resource === res);
        const allMatch = history.find((j) => j.resource === 'ALL');
        const match =
          specificMatch && allMatch
            ? new Date(specificMatch.startedAt).getTime() >=
              new Date(allMatch.startedAt).getTime() - 1000 * 60 * 60 * 12
              ? specificMatch
              : allMatch
            : specificMatch || allMatch;

        const totalForResource =
          res === 'PRODUCTS'
            ? sampleState.stores.reduce((a, s) => a + s.productsCount, 0)
            : res === 'ORDERS'
              ? sampleState.stores.reduce((a, s) => a + s.ordersCount, 0)
              : sampleState.stores.reduce((a, s) => a + s.customersCount, 0);

        return {
          resource: res,
          status: match ? match.status : 'SUCCEEDED',
          lastSyncedAt: match ? match.completedAt || match.startedAt : null,
          recordsSynced:
            match && match.resource === res ? match.recordsSynced : totalForResource,
          errorMessage: match?.errorMessage,
        };
      };

      return {
        resources: [latestFor('PRODUCTS'), latestFor('ORDERS'), latestFor('CUSTOMERS')],
        history,
      };
    }

    // Live API mode: fetch history from /sync/history and store list
    const historyParams: Record<string, string | number> = { page: 1, page_size: 20 };
    if (storeId && storeId !== 'ALL') {
      historyParams.store_id = storeId;
    }

    const [historyRes, stores] = await Promise.all([
      apiClient.get<BackendPaginatedResponse<BackendSyncStatusResponse>>('/sync/history', {
        params: historyParams,
      }),
      storesService.listStores('api'),
    ]);

    const storeMap = new Map(stores.map((s) => [s.id, storeLabel(s)]));
    const disconnectedIds = new Set(stores.filter((s) => !isStoreConnected(s)).map((s) => s.id));

    let filteredItems = historyRes.items || [];
    if (storeId && storeId !== 'ALL') {
      filteredItems = filteredItems.filter((i) => i.store_id === storeId);
    }

    const history: SyncJob[] = filteredItems.map((s) => ({
      ...mapBackendSyncStatusToJob(s, storeMap.get(s.store_id) || 'Connected Store'),
      isHistorical: disconnectedIds.has(s.store_id),
    }));

    // If storeId is provided and store status endpoint exists, check latest store status
    if (storeId && storeId !== 'ALL') {
      try {
        const latestStatus = await apiClient.get<BackendSyncStatusResponse>(
          `/sync/stores/${encodeURIComponent(storeId)}/status`
        );
        if (latestStatus && !history.some((h) => h.id === latestStatus.sync_id)) {
          history.unshift({
            ...mapBackendSyncStatusToJob(
              latestStatus,
              storeMap.get(latestStatus.store_id) || 'Connected Store'
            ),
            isHistorical: disconnectedIds.has(latestStatus.store_id),
          });
        }
      } catch {
        // No sync yet or failed lookup
      }
    }

    const targetStore = storeId && storeId !== 'ALL' ? stores.find((s) => s.id === storeId) : null;
    const storeCountFor = (res: 'PRODUCTS' | 'ORDERS' | 'CUSTOMERS'): number => {
      if (targetStore) {
        return res === 'PRODUCTS'
          ? targetStore.productsCount
          : res === 'ORDERS'
            ? targetStore.ordersCount
            : targetStore.customersCount;
      }
      return stores.filter(isStoreConnected).reduce(
        (sum, s) =>
          sum + (res === 'PRODUCTS' ? s.productsCount : res === 'ORDERS' ? s.ordersCount : s.customersCount),
        0
      );
    };

    // Without a selected store, the summary describes connected stores only.
    const summarized = targetStore ? history : history.filter((j) => !j.isHistorical);
    const latestFor = (res: 'PRODUCTS' | 'ORDERS' | 'CUSTOMERS'): SyncResourceSummary => {
      const specificMatch = summarized.find((j) => j.resource === res);
      const allMatch = summarized.find((j) => j.resource === 'ALL');
      const match = specificMatch || allMatch;

      // Select resource-specific sync count, or actual store entity count if only an ALL log exists
      const count = specificMatch ? specificMatch.recordsSynced : storeCountFor(res);

      return {
        resource: res,
        status: match ? match.status : 'SUCCEEDED',
        lastSyncedAt: match ? match.completedAt || match.startedAt : null,
        recordsSynced: count,
        errorMessage: match?.errorMessage,
      };
    };

    return {
      resources: [latestFor('PRODUCTS'), latestFor('ORDERS'), latestFor('CUSTOMERS')],
      history,
    };
  },

  async triggerSync(
    payload: { storeId?: string; resource: SyncResourceType },
    mode: DataMode
  ): Promise<SyncJob> {
    if (mode === 'sample') {
      const store =
        sampleState.stores.find((s) => s.id === payload.storeId) || sampleState.stores[0];
      const now = new Date().toISOString();
      const job: SyncJob = {
        id: `sync_${Math.floor(9100 + Math.random() * 899)}`,
        storeId: payload.storeId || 'ALL',
        storeName: payload.storeId && store ? store.name : 'All Connected Stores (Sample)',
        resource: payload.resource,
        status: 'RUNNING',
        startedAt: now,
        completedAt: null,
        recordsSynced: 0,
        durationSeconds: null,
        triggeredBy: sampleState.user.fullName,
        errorMessage: null,
        retryable: false,
      };
      sampleState.syncJobs = [job, ...sampleState.syncJobs];

      if (payload.storeId && store) {
        store.status = 'SYNCING';
      }

      return job;
    }

    const stores = await storesService.listStores('api');
    const trigger = async (storeId: string): Promise<SyncJob> => {
      const res = await apiClient.post<BackendSyncStatusResponse>(
        `/sync/stores/${encodeURIComponent(storeId)}`,
        { resource_type: payload.resource || 'ALL' }
      );
      return mapBackendSyncStatusToJob(
        res,
        stores.find((s) => s.id === storeId)?.name || 'Connected Store'
      );
    };

    if (payload.storeId && payload.storeId !== 'ALL') {
      return trigger(payload.storeId);
    }

    // "All stores": start one run per connected store. Stores that cannot start (for
    // example because a run is already in progress) do not stop the others.
    const connected = stores.filter((s) => s.status === 'CONNECTED');
    if (connected.length === 0) {
      throw new Error('No connected Shopify store found. Please connect a store first.');
    }
    const outcomes = await Promise.allSettled(connected.map((s) => trigger(s.id)));
    const started = outcomes.filter((o) => o.status === 'fulfilled').map((o) => o.value);
    if (started.length === 0) {
      throw (outcomes[0] as PromiseRejectedResult).reason;
    }
    return started[0];
  },

  completeSampleSyncJob(jobId: string): SyncJob | null {
    const job = sampleState.syncJobs.find((j) => j.id === jobId);
    if (!job) return null;

    const now = new Date().toISOString();
    job.status = 'SUCCEEDED';
    job.completedAt = now;
    job.durationSeconds = 14;
    job.recordsSynced =
      job.resource === 'PRODUCTS'
        ? 148
        : job.resource === 'ORDERS'
          ? 216
          : job.resource === 'CUSTOMERS'
            ? 184
            : 468;
    job.errorMessage = null;
    job.retryable = false;

    const store = sampleState.stores.find((s) => s.id === job.storeId);
    if (store) {
      store.status = 'CONNECTED';
      store.errorMessage = null;
      store.lastSyncedAt = now;
    } else {
      sampleState.stores.forEach((s) => {
        s.status = 'CONNECTED';
        s.errorMessage = null;
        s.lastSyncedAt = now;
      });
    }

    return { ...job };
  },

  async retrySyncJob(jobId: string, mode: DataMode): Promise<SyncJob> {
    if (mode === 'sample') {
      const original = sampleState.syncJobs.find((j) => j.id === jobId);
      if (original) {
        original.retryable = false;
      }
      return this.triggerSync(
        {
          storeId: original?.storeId,
          resource: original?.resource || 'ALL',
        },
        'sample'
      );
    }

    const overview = await this.getSyncOverview('api');
    const job = overview.history.find((j) => j.id === jobId);
    const storeId = job?.storeId;
    const resource = job?.resource || 'ALL';
    return this.triggerSync({ storeId, resource }, 'api');
  },

  async clearHistory(mode: DataMode): Promise<{ message: string; deleted_count: number }> {
    if (mode === 'sample') {
      const count = sampleState.syncJobs.length;
      sampleState.syncJobs = [];
      return {
        message: 'Synchronization history cleared successfully',
        deleted_count: count,
      };
    }

    const res = await apiClient.delete<{ message: string; deleted_count: number }>('/sync/history');
    return res;
  },
};
