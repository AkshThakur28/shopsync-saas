import { sampleState } from '../data/sampleData';
import type { DataMode, PaginatedResponse, Product, ProductStatus } from '../types';
import { paginateItems } from '../utils/validation';
import { apiClient } from './api';

export interface ProductQueryParams {
  search?: string;
  status?: ProductStatus | 'ALL';
  storeId?: string;
  vendor?: string;
  page?: number;
  pageSize?: number;
}

interface BackendProduct {
  id: string;
  tenant_id: string;
  store_id: string;
  shopify_product_id: string;
  title: string;
  handle: string | null;
  vendor: string | null;
  product_type: string | null;
  status: string;
  variants_count: number;
  raw_data?: Record<string, any> | null;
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

function mapBackendProduct(p: BackendProduct): Product {
  const normalizedStatus: ProductStatus =
    p.status?.toUpperCase() === 'ARCHIVED'
      ? 'ARCHIVED'
      : p.status?.toUpperCase() === 'DRAFT'
        ? 'DRAFT'
        : 'ACTIVE';

  // raw_data is the Shopify node (see PRODUCTS_QUERY in the backend). Rows synced
  // before a field was requested simply lack it, and are shown as unknown.
  const raw = p.raw_data;
  const minPrice = raw?.priceRangeV2?.minVariantPrice;
  const price = Number(minPrice?.amount ?? raw?.price ?? NaN);

  return {
    id: p.id,
    shopifyProductId: p.shopify_product_id,
    title: p.title,
    sku: p.handle || null,
    vendor: p.vendor || 'Unknown Vendor',
    category: p.product_type || undefined,
    status: normalizedStatus,
    price: Number.isFinite(price) ? price : null,
    currency: String(minPrice?.currencyCode ?? raw?.currency ?? 'USD'),
    inventoryQuantity: typeof raw?.totalInventory === 'number' ? raw.totalInventory : null,
    imageUrl: raw?.featuredMedia?.preview?.image?.url ?? null,
    storeId: p.store_id,
    storeName: 'Connected Store',
    updatedAt: p.updated_at,
    description: raw?.description || undefined,
    variantsCount: p.variants_count ?? 1,
  };
}

export const productsService = {
  async listProducts(
    params: ProductQueryParams,
    mode: DataMode
  ): Promise<PaginatedResponse<Product>> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 8;

    if (mode === 'sample') {
      const query = (params.search || '').trim().toLowerCase();
      const filtered = sampleState.products.filter((product) => {
        if (params.status && params.status !== 'ALL' && product.status !== params.status) {
          return false;
        }
        if (params.storeId && params.storeId !== 'ALL' && product.storeId !== params.storeId) {
          return false;
        }
        if (params.vendor && params.vendor !== 'ALL' && product.vendor !== params.vendor) {
          return false;
        }
        if (query) {
          const haystack = `${product.title} ${product.sku || ''} ${product.vendor} ${product.storeName}`.toLowerCase();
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
    if (params.vendor && params.vendor !== 'ALL') {
      queryParams.vendor = params.vendor;
    }
    if (params.status && params.status !== 'ALL') {
      queryParams.status = params.status;
    }
    if (params.storeId && params.storeId !== 'ALL') {
      queryParams.store_id = params.storeId;
    }

    const res = await apiClient.get<BackendPaginatedResponse<BackendProduct>>('/products', {
      params: queryParams,
    });

    return {
      items: (res.items || []).map(mapBackendProduct),
      total: res.total,
      page: res.page,
      pageSize: res.page_size,
      totalPages: res.total_pages,
    };
  },

  async getProduct(productId: string, mode: DataMode): Promise<Product | null> {
    if (mode === 'sample') {
      return sampleState.products.find((p) => p.id === productId) || null;
    }
    try {
      const res = await apiClient.get<BackendProduct>(`/products/${encodeURIComponent(productId)}`);
      return res ? mapBackendProduct(res) : null;
    } catch {
      return null;
    }
  },
};
