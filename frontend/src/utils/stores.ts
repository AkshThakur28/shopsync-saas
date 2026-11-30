import type { ShopifyStore } from '../types';
import { isStoreConnected } from './syncAvailability';

/** Store name that also states when the store is disconnected. */
export function storeLabel(store: ShopifyStore): string {
  return isStoreConnected(store) ? store.name : `${store.name} (Disconnected)`;
}

/** Replaces the placeholder store name on API rows with the store's label. */
export function withStoreName<T extends { storeId: string; storeName: string }>(
  row: T,
  stores: ShopifyStore[] | null
): T {
  const store = stores?.find((s) => s.id === row.storeId);
  return store ? { ...row, storeName: storeLabel(store) } : row;
}
