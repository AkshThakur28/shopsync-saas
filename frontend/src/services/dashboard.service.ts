import {
  SAMPLE_PRODUCT_DISTRIBUTION,
  SAMPLE_SALES_SERIES,
  sampleState,
} from '../data/sampleData';
import type {
  DashboardMetrics,
  DashboardOverviewData,
  DataMode,
  Order,
  OrderPaymentStatus,
  ProductDistributionPoint,
  SalesTrendPoint,
  ShopifyStore,
  SyncJob,
  SyncResourceType,
} from '../types';
import { isRetryable, mapSyncStatus } from '../utils/sync';
import { storeLabel } from '../utils/stores';
import { isStoreConnected } from '../utils/syncAvailability';
import { apiClient } from './api';
import { fromShopifyFulfillment } from './orders.service';
import { storesService } from './stores.service';

interface BackendStoreSummary {
  id: string;
  shop_domain: string;
  is_active: boolean;
  is_demo: boolean;
  last_sync: string | null;
  sync_status: string | null;
}

interface BackendDashboardSummary {
  total_stores: number;
  total_products: number;
  total_orders: number;
  total_customers: number;
  total_revenue: number | string;
  currency: string;
  products_by_type: { product_type: string | null; count: number }[];
  stores: BackendStoreSummary[];
  last_sync_time: string | null;
}

interface BackendRecentOrder {
  id: string;
  shopify_order_id: string;
  order_number: string;
  customer_email: string | null;
  total_price: number | string;
  currency: string;
  financial_status: string;
  fulfillment_status: string | null;
  store_id: string;
  placed_at: string;
}

interface BackendSalesTrend {
  currency: string;
  points: { date: string; orders: number; sales: number | string }[];
}

interface BackendSyncActivity {
  id: string;
  store_id: string;
  shop_domain: string;
  resource_type: SyncResourceType;
  status: string;
  items_synced: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export const dashboardService = {
  async getOverview(mode: DataMode, range: '7d' | '14d' = '14d'): Promise<DashboardOverviewData> {
    if (mode === 'sample') {
      const connectedStores = sampleState.stores.filter((s) => s.status !== 'DISCONNECTED');
      const totalProducts = connectedStores.reduce((acc, s) => acc + s.productsCount, 0);
      const totalOrders = connectedStores.reduce((acc, s) => acc + s.ordersCount, 0);
      const totalCustomers = connectedStores.reduce((acc, s) => acc + s.customersCount, 0);
      const series = range === '7d' ? SAMPLE_SALES_SERIES.slice(-7) : SAMPLE_SALES_SERIES;
      const latestSync =
        sampleState.syncJobs[0]?.completedAt || sampleState.syncJobs[0]?.startedAt || null;

      return {
        metrics: {
          connectedStoresCount: connectedStores.length,
          totalProducts,
          totalOrders,
          totalCustomers,
          currency: 'USD',
          lastSyncAt: latestSync,
          ordersChangePct: 12.4,
          productsChangePct: 4.2,
          customersChangePct: 9.1,
        },
        salesSeries: series,
        productDistribution: SAMPLE_PRODUCT_DISTRIBUTION,
        recentOrders: sampleState.orders.slice(0, 5),
        recentSyncJobs: sampleState.syncJobs.slice(0, 5),
        stores: sampleState.stores,
      };
    }

    // Live API mode. Failures propagate so the page shows an error, never false zeros.
    const days = range === '7d' ? 7 : 14;
    const [summary, trend, recentOrdersRes, syncActivityRes, backendStores] = await Promise.all([
      apiClient.get<BackendDashboardSummary>('/dashboard/summary'),
      apiClient.get<BackendSalesTrend>('/dashboard/sales-trend', { params: { days } }),
      apiClient.get<BackendRecentOrder[]>('/dashboard/recent-orders', { params: { limit: 10 } }),
      apiClient.get<BackendSyncActivity[]>('/dashboard/sync-activity', { params: { limit: 10 } }),
      storesService.listStores('api'),
    ]);

    const syncStatusByStore = new Map(summary.stores.map((s) => [s.id, s.sync_status]));
    const storesRes: ShopifyStore[] = backendStores.map((s) => {
      if (s.status !== 'CONNECTED') return s;
      const latest = syncStatusByStore.get(s.id);
      if (latest === 'FAILED') return { ...s, status: 'ERROR' };
      if (latest === 'IN_PROGRESS') return { ...s, status: 'SYNCING' };
      return s;
    });
    const storeNames = new Map(storesRes.map((s) => [s.id, storeLabel(s)]));
    const disconnectedIds = new Set(storesRes.filter((s) => !isStoreConnected(s)).map((s) => s.id));

    const recentOrders: Order[] = recentOrdersRes.map((o) => {
      const totalAmt = Number(o.total_price) || 0;
      return {
        id: o.id,
        orderNumber: o.order_number,
        customerId: null,
        customerName: o.customer_email ? o.customer_email.split('@')[0] : 'Customer',
        customerEmail: o.customer_email || '—',
        createdAt: o.placed_at,
        subtotal: totalAmt,
        shippingTotal: 0,
        taxTotal: 0,
        totalAmount: totalAmt,
        currency: o.currency,
        paymentStatus: (o.financial_status?.toUpperCase() || 'UNKNOWN') as OrderPaymentStatus,
        fulfillmentStatus: fromShopifyFulfillment(o.fulfillment_status),
        storeId: o.store_id,
        storeName: storeNames.get(o.store_id) || 'Shopify Store',
        lineItems: [],
      };
    });

    const recentSyncJobs: SyncJob[] = syncActivityRes.map((a) => {
      const started = new Date(a.started_at).getTime();
      const completed = a.completed_at ? new Date(a.completed_at).getTime() : null;
      const status = mapSyncStatus(a.status);
      return {
        id: a.id,
        storeId: a.store_id,
        storeName: storeNames.get(a.store_id) || a.shop_domain,
        resource: a.resource_type,
        status,
        startedAt: a.started_at,
        completedAt: a.completed_at,
        recordsSynced: a.items_synced || 0,
        durationSeconds: completed ? Math.max(1, Math.round((completed - started) / 1000)) : null,
        triggeredBy: 'Manual Trigger',
        errorMessage: a.error_message,
        retryable: isRetryable(status),
        isHistorical: disconnectedIds.has(a.store_id),
      };
    });

    const salesSeries: SalesTrendPoint[] = trend.points.map((p) => ({
      date: p.date,
      label: new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      orders: p.orders,
      sales: Number(p.sales) || 0,
    }));

    const productDistribution: ProductDistributionPoint[] = summary.products_by_type.map((t) => ({
      name: t.product_type || 'Uncategorized',
      count: t.count,
      sharePct: Math.round((t.count / summary.total_products) * 100),
    }));

    const metrics: DashboardMetrics = {
      connectedStoresCount: summary.total_stores,
      totalProducts: summary.total_products,
      totalOrders: summary.total_orders,
      totalCustomers: summary.total_customers,
      currency: summary.currency,
      lastSyncAt: summary.last_sync_time,
      ordersChangePct: null,
      productsChangePct: null,
      customersChangePct: null,
    };

    return {
      metrics,
      salesSeries,
      productDistribution,
      recentOrders,
      recentSyncJobs,
      stores: storesRes,
    };
  },
};
