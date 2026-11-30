import type { ShopifyStore } from '../types';

export const NO_CONNECTED_STORE_MESSAGE = 'Connect a Shopify store to start synchronization.';
export const STORE_DISCONNECTED_MESSAGE =
  'This store is disconnected. Reconnect it to start synchronization.';

/** ERROR and SYNCING stores are still connected: their last run failed or is running. */
export function isStoreConnected(store: ShopifyStore): boolean {
  return store.status !== 'DISCONNECTED';
}

/** Whether a store, or any store for 'ALL', can be synchronized. */
export function canSyncStore(stores: ShopifyStore[] | null, storeId: string): boolean {
  if (!stores) return false;
  return stores.some((s) => (storeId === 'ALL' || s.id === storeId) && isStoreConnected(s));
}

export interface SyncAvailability {
  available: boolean;
  /** Why synchronization is unavailable; null while the stores are still loading. */
  message: string | null;
}

/**
 * Decides whether sync controls are enabled for the selected store ('ALL' = every store).
 * This only guides the user: the backend validates each request itself.
 */
export function getSyncAvailability(
  stores: ShopifyStore[] | null,
  selectedStoreId = 'ALL'
): SyncAvailability {
  if (canSyncStore(stores, selectedStoreId)) return { available: true, message: null };
  if (!stores) return { available: false, message: null };
  return {
    available: false,
    message: stores.some(isStoreConnected)
      ? STORE_DISCONNECTED_MESSAGE
      : NO_CONNECTED_STORE_MESSAGE,
  };
}
