import { sampleState } from '../data/sampleData';
import type {
  DataMode,
  Order,
  OrderFulfillmentStatus,
  OrderPaymentStatus,
  PaginatedResponse,
} from '../types';
import { paginateItems } from '../utils/validation';
import { apiClient } from './api';

export interface OrderQueryParams {
  search?: string;
  paymentStatus?: OrderPaymentStatus | 'ALL';
  fulfillmentStatus?: OrderFulfillmentStatus | 'ALL';
  storeId?: string;
  page?: number;
  pageSize?: number;
}

interface BackendOrder {
  id: string;
  tenant_id: string;
  store_id: string;
  shopify_order_id: string;
  order_number: string;
  email: string | null;
  total_price: number | string;
  currency: string;
  financial_status: string;
  fulfillment_status: string | null;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

interface BackendPaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

// Shopify reports PARTIALLY_FULFILLED where the UI uses PARTIAL.
export function fromShopifyFulfillment(status: string | null | undefined): OrderFulfillmentStatus {
  const value = status?.toUpperCase() || 'UNFULFILLED';
  return (value === 'PARTIALLY_FULFILLED' ? 'PARTIAL' : value) as OrderFulfillmentStatus;
}

function mapBackendOrder(o: BackendOrder): Order {
  const totalAmt = Number(o.total_price) || 0;
  const paymentStatus = (o.financial_status?.toUpperCase() || 'UNKNOWN') as OrderPaymentStatus;
  const fulfillmentStatus = fromShopifyFulfillment(o.fulfillment_status);

  return {
    id: o.id,
    orderNumber: o.order_number,
    customerId: null,
    customerName: o.email ? o.email.split('@')[0] : 'Customer',
    customerEmail: o.email || '—',
    createdAt: o.placed_at || o.created_at,
    subtotal: totalAmt,
    shippingTotal: 0,
    taxTotal: 0,
    totalAmount: totalAmt,
    currency: o.currency || 'USD',
    paymentStatus,
    fulfillmentStatus,
    storeId: o.store_id,
    storeName: 'Connected Store',
    lineItems: [],
  };
}

export const ordersService = {
  async listOrders(
    params: OrderQueryParams,
    mode: DataMode
  ): Promise<PaginatedResponse<Order>> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 8;

    if (mode === 'sample') {
      const query = (params.search || '').trim().toLowerCase();
      const filtered = sampleState.orders.filter((order) => {
        if (
          params.paymentStatus &&
          params.paymentStatus !== 'ALL' &&
          order.paymentStatus !== params.paymentStatus
        ) {
          return false;
        }
        if (
          params.fulfillmentStatus &&
          params.fulfillmentStatus !== 'ALL' &&
          order.fulfillmentStatus !== params.fulfillmentStatus
        ) {
          return false;
        }
        if (params.storeId && params.storeId !== 'ALL' && order.storeId !== params.storeId) {
          return false;
        }
        if (query) {
          const haystack = `${order.orderNumber} ${order.customerName} ${order.customerEmail} ${order.storeName}`.toLowerCase();
          return haystack.includes(query);
        }
        return true;
      });

      return paginateItems(filtered, page, pageSize);
    }

    const queryParams: Record<string, string | number> = {
      page,
      page_size: pageSize,
    };
    if (params.search?.trim()) {
      queryParams.search = params.search.trim();
    }
    // Map paymentStatus to backend's actual 'status' parameter
    if (params.paymentStatus && params.paymentStatus !== 'ALL') {
      queryParams.status = params.paymentStatus;
    }
    if (params.fulfillmentStatus && params.fulfillmentStatus !== 'ALL') {
      queryParams.fulfillment_status =
        params.fulfillmentStatus === 'PARTIAL' ? 'PARTIALLY_FULFILLED' : params.fulfillmentStatus;
    }
    if (params.storeId && params.storeId !== 'ALL') {
      queryParams.store_id = params.storeId;
    }

    const res = await apiClient.get<BackendPaginatedResponse<BackendOrder>>('/orders', {
      params: queryParams,
    });

    return {
      items: (res.items || []).map(mapBackendOrder),
      total: res.total,
      page: res.page,
      pageSize: res.page_size,
      totalPages: res.total_pages,
    };
  },

  async getOrder(orderId: string, mode: DataMode): Promise<Order | null> {
    if (mode === 'sample') {
      return sampleState.orders.find((o) => o.id === orderId) || null;
    }
    const res = await apiClient.get<BackendOrder>(`/orders/${encodeURIComponent(orderId)}`);
    return res ? mapBackendOrder(res) : null;
  },
};
