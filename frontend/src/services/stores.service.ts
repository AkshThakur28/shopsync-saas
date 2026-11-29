import { sampleState } from '../data/sampleData';
import type { DataMode, ShopifyOAuthInitResponse, ShopifyStore } from '../types';
import { apiClient } from './api';

interface BackendStoreResponse {
  id: string;
  tenant_id: string;
  shop_domain: string;
  scope: string;
  is_active: boolean;
  is_demo: boolean;
  installed_at: string | null;
  created_at: string;
  products_count?: number;
  orders_count?: number;
  customers_count?: number;
  last_synced_at: string | null;
  api_version: string;
}

interface BackendOAuthInitResponse {
  authorization_url: string;
  state: string;
  shop: string;
}

function mapBackendStore(s: BackendStoreResponse): ShopifyStore {
  const baseName = s.shop_domain
    .replace(/\.myshopify\.com$/i, '')
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

  const scopes = s.scope ? s.scope.split(',').map((p) => p.trim()).filter(Boolean) : [];

  return {
    id: s.id,
    name: s.is_demo ? `${baseName} (Sandbox Demo)` : baseName,
    shopifyDomain: s.shop_domain,
    status: s.is_active ? 'CONNECTED' : 'DISCONNECTED',
    lastSyncedAt: s.last_synced_at,
    productsCount: s.products_count ?? 0,
    ordersCount: s.orders_count ?? 0,
    customersCount: s.customers_count ?? 0,
    installedAt: s.installed_at || s.created_at || new Date().toISOString(),
    apiVersion: s.api_version,
    scopes,
    errorMessage: null,
    isSample: s.is_demo,
  };
}

export const storesService = {
  async listStores(mode: DataMode): Promise<ShopifyStore[]> {
    if (mode === 'sample') {
      return [...sampleState.stores];
    }
    const res = await apiClient.get<BackendStoreResponse[]>('/stores');
    return res.map(mapBackendStore);
  },

  async getStore(storeId: string, mode: DataMode): Promise<ShopifyStore | null> {
    if (mode === 'sample') {
      return sampleState.stores.find((s) => s.id === storeId) || null;
    }
    const res = await apiClient.get<BackendStoreResponse>(`/stores/${encodeURIComponent(storeId)}`);
    return res ? mapBackendStore(res) : null;
  },

  async initiateShopifyOAuth(
    shopDomain: string,
    mode: DataMode
  ): Promise<ShopifyOAuthInitResponse> {
    if (mode === 'sample') {
      const state = `sample_oauth_${Date.now()}`;
      const callbackUrl = `${window.location.origin}/stores?shopify_status=connected&shop=${encodeURIComponent(
        shopDomain
      )}&state=${encodeURIComponent(state)}`;
      return {
        authorizationUrl: callbackUrl,
        state,
        shopDomain,
      };
    }

    const res = await apiClient.post<BackendOAuthInitResponse>('/stores/shopify/connect', {
      shop: shopDomain,
    });

    return {
      authorizationUrl: res.authorization_url,
      state: res.state,
      shopDomain: res.shop,
    };
  },

  /** Connects the backend's demo sandbox store, which needs no Shopify credentials. */
  async connectDemoStore(): Promise<ShopifyStore> {
    return mapBackendStore(await apiClient.post<BackendStoreResponse>('/stores/demo/connect'));
  },

  completeSampleOAuthCallback(shopDomain: string): ShopifyStore {
    const existing = sampleState.stores.find(
      (s) => s.shopifyDomain.toLowerCase() === shopDomain.toLowerCase()
    );
    if (existing) {
      existing.status = 'CONNECTED';
      existing.errorMessage = null;
      existing.lastSyncedAt = new Date().toISOString();
      return { ...existing };
    }

    const baseName = shopDomain
      .replace(/\.myshopify\.com$/i, '')
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');

    const newStore: ShopifyStore = {
      id: `str_sample_${Date.now()}`,
      name: `${baseName} (Sample)`,
      shopifyDomain: shopDomain,
      status: 'CONNECTED',
      currency: 'USD',
      country: 'United States',
      lastSyncedAt: new Date().toISOString(),
      productsCount: 24,
      ordersCount: 86,
      customersCount: 62,
      installedAt: new Date().toISOString(),
      apiVersion: '2026-10',
      scopes: ['read_products', 'read_orders', 'read_customers'],
      errorMessage: null,
      isSample: true,
    };
    sampleState.stores = [newStore, ...sampleState.stores];
    return newStore;
  },

  async disconnectStore(storeId: string, mode: DataMode): Promise<void> {
    if (mode === 'sample') {
      sampleState.stores = sampleState.stores.filter((s) => s.id !== storeId);
      return;
    }
    await apiClient.delete(`/stores/${encodeURIComponent(storeId)}`);
  },
};
