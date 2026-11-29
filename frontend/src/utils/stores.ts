import type { ShopifyStore } from '../types';

/** Replaces the placeholder store name on API rows with the connected store's name. */
export function withStoreName<T extends { storeId: string; storeName: string }>(
  row: T,
  stores: ShopifyStore[] | null
): T {
  const store = stores?.find((s) => s.id === row.storeId);
  return store ? { ...row, storeName: store.name } : row;
}
