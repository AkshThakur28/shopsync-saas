import { sampleState } from '../data/sampleData';
import type { Customer, DataMode, PaginatedResponse } from '../types';
import { paginateItems } from '../utils/validation';
import { apiClient } from './api';

export interface CustomerQueryParams {
  search?: string;
  storeId?: string;
  minOrders?: 'ALL' | 'REPEAT' | 'HIGH_VALUE';
  page?: number;
  pageSize?: number;
}

interface BackendCustomer {
  id: string;
  tenant_id: string;
  store_id: string;
  shopify_customer_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  orders_count: number;
  total_spent: number | string;
  currency: string | null;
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

function mapBackendCustomer(c: BackendCustomer): Customer {
  const names = [c.first_name, c.last_name].filter(Boolean).join(' ');
  const fullName = names || (c.email ? c.email.split('@')[0] : 'Customer');

  return {
    id: c.id,
    fullName,
    email: c.email || '—',
    phone: c.phone || null,
    totalOrders: c.orders_count || 0,
    totalSpent: Number(c.total_spent) || 0,
    currency: c.currency,
    // Shopify does not report activity here; updated_at is only our last sync.
    lastActivityAt: null,
    storeId: c.store_id,
    storeName: 'Connected Store',
  };
}

export const customersService = {
  async listCustomers(
    params: CustomerQueryParams,
    mode: DataMode
  ): Promise<PaginatedResponse<Customer>> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 8;

    if (mode === 'sample') {
      const query = (params.search || '').trim().toLowerCase();
      const filtered = sampleState.customers.filter((customer) => {
        if (params.storeId && params.storeId !== 'ALL' && customer.storeId !== params.storeId) {
          return false;
        }
        if (params.minOrders === 'REPEAT' && customer.totalOrders < 3) {
          return false;
        }
        if (params.minOrders === 'HIGH_VALUE' && customer.totalSpent < 1000) {
          return false;
        }
        if (query) {
          const haystack = `${customer.fullName} ${customer.email} ${customer.phone || ''} ${customer.storeName}`.toLowerCase();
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
    if (params.storeId && params.storeId !== 'ALL') {
      queryParams.store_id = params.storeId;
    }
    if (params.minOrders === 'REPEAT') {
      queryParams.min_orders = 3;
    } else if (params.minOrders === 'HIGH_VALUE') {
      queryParams.min_spent = 1000;
    }

    const res = await apiClient.get<BackendPaginatedResponse<BackendCustomer>>('/customers', {
      params: queryParams,
    });

    return {
      items: (res.items || []).map(mapBackendCustomer),
      total: res.total,
      page: res.page,
      pageSize: res.page_size,
      totalPages: res.total_pages,
    };
  },
};
