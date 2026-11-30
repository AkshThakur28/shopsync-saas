import test from 'node:test';
import assert from 'node:assert/strict';
import { customersService } from './customers.service';
import { dashboardService } from './dashboard.service';
import { ordersService } from './orders.service';
import { productsService } from './products.service';
import { syncService } from './sync.service';
import { formatMoney } from '../utils/format';
import { mapSyncStatus } from '../utils/sync';

type Routes = Record<string, unknown | (() => Response)>;

/** Serves canned JSON by path and records every request. */
async function withApi<T>(routes: Routes, run: (calls: string[]) => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/api/v1', '');
    calls.push(`${init?.method || 'GET'} ${path}${url.search}`);
    if (!(path in routes)) return new Response('{}', { status: 404 });
    const body = routes[path];
    if (typeof body === 'function') return (body as () => Response)();
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const page = (item: unknown) => ({ items: [item], total: 1, page: 1, page_size: 8, total_pages: 1 });
const serverError = () => new Response('{"error":{"message":"boom"}}', {
  status: 500,
  headers: { 'Content-Type': 'application/json' },
});
const store = (id: string, active = true) => ({
  id,
  shop_domain: `${id}.myshopify.com`,
  scope: 'read_products',
  is_active: active,
  is_demo: false,
  installed_at: '2026-11-01T00:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  last_synced_at: null,
  api_version: '2026-10',
});
const syncRow = (id: string, status: string) => ({
  sync_id: id,
  store_id: 'a',
  resource_type: 'ALL',
  status,
  items_synced: 0,
  error_message: null,
  started_at: '2026-11-01T00:00:00Z',
  completed_at: null,
});

test('mapSyncStatus distinguishes partial results from running jobs', () => {
  assert.equal(mapSyncStatus('SUCCESS'), 'SUCCEEDED');
  assert.equal(mapSyncStatus('FAILED'), 'FAILED');
  assert.equal(mapSyncStatus('PARTIAL'), 'PARTIAL');
  assert.equal(mapSyncStatus('IN_PROGRESS'), 'RUNNING');
});

test('formatMoney never invents a currency or an amount', () => {
  assert.equal(formatMoney(null, 'USD'), '—');
  assert.equal(formatMoney(1234.5, null), '1,234.50');
  assert.equal(formatMoney(10, 'EUR'), '€10.00');
});

test('products without price or inventory are shown as unknown', async () => {
  const base = { id: 'p', store_id: 's', title: 'T', status: 'ACTIVE', variants_count: 4 };
  const bare = await withApi({ '/products': page({ ...base, raw_data: {} }) }, () =>
    productsService.listProducts({}, 'api')
  );
  assert.equal(bare.items[0].price, null);
  assert.equal(bare.items[0].inventoryQuantity, null);

  const full = await withApi(
    {
      '/products': page({
        ...base,
        raw_data: {
          totalInventory: 0,
          description: 'D',
          priceRangeV2: { minVariantPrice: { amount: '12.50', currencyCode: 'INR' } },
          featuredMedia: { preview: { image: { url: 'https://cdn.example/x.jpg' } } },
        },
      }),
    },
    () => productsService.listProducts({}, 'api')
  );
  const product = full.items[0];
  assert.equal(product.price, 12.5);
  assert.equal(product.currency, 'INR');
  assert.equal(product.inventoryQuantity, 0);
  assert.equal(product.description, 'D');
  assert.equal(product.imageUrl, 'https://cdn.example/x.jpg');
});

test('customer currency comes from the API and is never assumed to be USD', async () => {
  const row = { id: 'c', store_id: 's', orders_count: 1, total_spent: '5.00', currency: null };
  const res = await withApi({ '/customers': page(row) }, () =>
    customersService.listCustomers({}, 'api')
  );
  assert.equal(res.items[0].currency, null);
});

test('orders use the Shopify order date and translate partial fulfillment both ways', async () => {
  const row = {
    id: 'o',
    store_id: 's',
    order_number: '#1',
    total_price: '1',
    currency: 'USD',
    financial_status: 'PAID',
    fulfillment_status: 'PARTIALLY_FULFILLED',
    placed_at: '2026-10-01T00:00:00Z',
    created_at: '2026-11-29T00:00:00Z',
  };
  await withApi({ '/orders': page(row) }, async (calls) => {
    const res = await ordersService.listOrders({ fulfillmentStatus: 'PARTIAL' }, 'api');
    assert.equal(res.items[0].fulfillmentStatus, 'PARTIAL');
    assert.equal(res.items[0].createdAt, '2026-10-01T00:00:00Z');
    assert.match(calls[0], /fulfillment_status=PARTIALLY_FULFILLED/);
  });
});

test('dashboard surfaces API failures instead of showing zeros', async () => {
  await assert.rejects(
    withApi({ '/dashboard/summary': serverError, '/stores': [] }, () =>
      dashboardService.getOverview('api')
    )
  );
});

test('sync overview surfaces API failures instead of an empty history', async () => {
  await assert.rejects(
    withApi({ '/sync/history': serverError, '/stores': [] }, () =>
      syncService.getSyncOverview('api')
    )
  );
});

test('syncing all stores starts every connected store and skips disconnected ones', async () => {
  const conflict = () => new Response('{"error":{"message":"already running"}}', {
    status: 409,
    headers: { 'Content-Type': 'application/json' },
  });
  await withApi(
    {
      '/stores': [store('a'), store('b'), store('c', false)],
      '/sync/stores/a': conflict,
      '/sync/stores/b': syncRow('run-b', 'IN_PROGRESS'),
    },
    async (calls) => {
      const job = await syncService.triggerSync({ resource: 'ALL' }, 'api');
      assert.equal(job.id, 'run-b');
      const triggered = calls.filter((c) => c.startsWith('POST'));
      assert.deepEqual(triggered, ['POST /sync/stores/a', 'POST /sync/stores/b']);
    }
  );
});

test('runs of disconnected stores are kept as historical and left out of the summary', async () => {
  const rows = [
    { ...syncRow('old', 'FAILED'), store_id: 'b', resource_type: 'PRODUCTS', items_synced: 99 },
    { ...syncRow('new', 'SUCCESS'), store_id: 'a', resource_type: 'PRODUCTS', items_synced: 5 },
  ];
  const routes = {
    '/sync/history': { items: rows, total: 2, page: 1, page_size: 20, total_pages: 1 },
    '/stores': [store('a'), store('b', false)],
    '/sync/stores/b/status': rows[0],
  };
  const all = await withApi(routes, () => syncService.getSyncOverview('api'));
  assert.deepEqual(
    all.history.map((j) => [j.id, j.isHistorical]),
    [['old', true], ['new', false]]
  );
  assert.match(all.history[0].storeName, /\(Disconnected\)$/);
  assert.deepEqual([all.resources[0].status, all.resources[0].recordsSynced], ['SUCCEEDED', 5]);

  const selected = await withApi(routes, () => syncService.getSyncOverview('api', 'b'));
  assert.equal(selected.resources[0].recordsSynced, 99);
});
