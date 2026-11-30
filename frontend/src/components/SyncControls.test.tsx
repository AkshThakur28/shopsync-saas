import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DisconnectedStoreNotice } from './DataStates';
import { ResourceSyncButton, SyncAllButton, SyncUnavailableNotice } from './SyncControls';
import { storesService } from '../services/stores.service';
import { syncService } from '../services/sync.service';
import type { ShopifyStore, StoreConnectionStatus } from '../types';
import { storeLabel, withStoreName } from '../utils/stores';
import {
  NO_CONNECTED_STORE_MESSAGE,
  STORE_DISCONNECTED_MESSAGE,
  canSyncStore,
  getSyncAvailability,
} from '../utils/syncAvailability';

const store = (id: string, status: StoreConnectionStatus) =>
  ({ id, name: id, status }) as ShopifyStore;

const LABELS = ['Sync all stores', 'Sync products', 'Sync orders', 'Sync customers'];

/** Renders the controls of the Synchronization page for a given store list. */
function renderControls(stores: ShopifyStore[] | null, selected = 'ALL', busy = false) {
  const { available, message } = getSyncAvailability(stores, selected);
  const props = { available, busy, spinning: false, onClick: () => {} };
  return renderToStaticMarkup(
    <MemoryRouter>
      <SyncUnavailableNotice message={message} />
      <SyncAllButton label={LABELS[0]} {...props} />
      {LABELS.slice(1).map((label) => (
        <ResourceSyncButton key={label} label={label} {...props} />
      ))}
    </MemoryRouter>
  );
}

function isDisabled(html: string, label: string): boolean {
  const button = html.match(/<button.*?<\/button>/g)?.find((b) => b.includes(label));
  assert.ok(button, `button "${label}" is rendered`);
  return /<button[^>]* disabled=""/.test(button);
}

test('connected store: every sync button is enabled and no notice is shown', () => {
  const html = renderControls([store('a', 'CONNECTED')]);
  for (const label of LABELS) assert.equal(isDisabled(html, label), false, label);
  assert.ok(!html.includes('sync-unavailable-notice'));
});

test('no connected store: every sync button is disabled and the notice is shown', () => {
  for (const stores of [[], [store('a', 'DISCONNECTED'), store('b', 'DISCONNECTED')]]) {
    const html = renderControls(stores);
    for (const label of LABELS) assert.equal(isDisabled(html, label), true, label);
    assert.ok(html.includes(NO_CONNECTED_STORE_MESSAGE));
    assert.ok(html.includes('href="/stores"'));
    assert.ok(html.includes('aria-describedby="sync-unavailable-notice"'));
  }
});

test('while stores are loading: buttons are disabled without claiming nothing is connected', () => {
  const html = renderControls(null);
  for (const label of LABELS) assert.equal(isDisabled(html, label), true, label);
  assert.ok(!html.includes(NO_CONNECTED_STORE_MESSAGE));
});

test('connected but busy: buttons are disabled and no notice is shown', () => {
  const html = renderControls([store('a', 'CONNECTED')], 'ALL', true);
  for (const label of LABELS) assert.equal(isDisabled(html, label), true, label);
  assert.ok(!html.includes(NO_CONNECTED_STORE_MESSAGE));
});

test('availability follows the selected store', () => {
  const stores = [store('a', 'CONNECTED'), store('b', 'DISCONNECTED')];
  assert.equal(getSyncAvailability(stores, 'ALL').available, true);
  assert.equal(getSyncAvailability(stores, 'a').available, true);
  assert.deepEqual(getSyncAvailability(stores, 'b'), {
    available: false,
    message: STORE_DISCONNECTED_MESSAGE,
  });
});

test('a store whose last sync failed or is running still counts as connected', () => {
  assert.equal(getSyncAvailability([store('a', 'ERROR')]).available, true);
  assert.equal(getSyncAvailability([store('a', 'SYNCING')]).available, true);
});

test('retry is possible only for a connected store', () => {
  const stores = [store('a', 'CONNECTED'), store('b', 'DISCONNECTED')];
  assert.equal(canSyncStore(stores, 'a'), true);
  assert.equal(canSyncStore(stores, 'b'), false);
  assert.equal(canSyncStore(stores, 'removed'), false);
  assert.equal(canSyncStore(null, 'a'), false);
});

test('disconnecting and reconnecting updates the controls and keeps data and history', async () => {
  let active = true;
  const run = {
    sync_id: 'run-1',
    store_id: 'a',
    resource_type: 'ALL',
    status: 'SUCCESS',
    items_synced: 21,
    error_message: null,
    started_at: '2026-11-01T00:00:00Z',
    completed_at: '2026-11-01T00:00:05Z',
  };
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace('/api/v1', '');
    const call = `${init?.method || 'GET'} ${path}`;
    calls.push(call);
    if (call === 'DELETE /stores/a') active = false;
    if (call === 'POST /stores/demo/connect') active = true;
    const row = {
      id: 'a',
      shop_domain: 'a.myshopify.com',
      scope: '',
      is_active: active,
      is_demo: true,
      installed_at: null,
      created_at: '2026-11-01T00:00:00Z',
      products_count: 17,
      orders_count: 1,
      customers_count: 3,
      last_synced_at: run.completed_at,
      api_version: '2026-10',
    };
    const body =
      path === '/sync/history'
        ? { items: [run], total: 1, page: 1, page_size: 20, total_pages: 1 }
        : path === '/stores'
          ? [row]
          : row;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    assert.equal(getSyncAvailability(await storesService.listStores('api')).available, true);

    await storesService.disconnectStore('a', 'api');
    const disconnected = await storesService.listStores('api');
    assert.equal(getSyncAvailability(disconnected).message, NO_CONNECTED_STORE_MESSAGE);
    assert.deepEqual(
      [disconnected[0].productsCount, disconnected[0].ordersCount, disconnected[0].customersCount],
      [17, 1, 3]
    );
    const overview = await syncService.getSyncOverview('api');
    assert.deepEqual(
      overview.history.map((j) => j.id),
      ['run-1']
    );

    await assert.rejects(
      syncService.triggerSync({ resource: 'ALL' }, 'api'),
      /No connected Shopify store found/
    );
    assert.ok(!calls.some((c) => c.startsWith('POST /sync')), 'no sync request is sent');
    assert.ok(!calls.includes('DELETE /sync/history'), 'history is not deleted');

    await storesService.connectDemoStore();
    assert.equal(getSyncAvailability(await storesService.listStores('api')).available, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a disconnected store is labelled in filters and on its records', () => {
  const stores = [store('Alpha', 'CONNECTED'), store('Beta', 'DISCONNECTED')];
  assert.deepEqual(stores.map(storeLabel), ['Alpha', 'Beta (Disconnected)']);
  const row = { storeId: 'Beta', storeName: 'Connected Store' };
  assert.equal(withStoreName(row, stores).storeName, 'Beta (Disconnected)');
});

test('the historical notice is shown only for a selected disconnected store', () => {
  const stores = [store('Alpha', 'CONNECTED'), store('Beta', 'DISCONNECTED')];
  const render = (storeId: string) =>
    renderToStaticMarkup(<DisconnectedStoreNotice stores={stores} storeId={storeId} />);
  assert.equal(render('ALL'), '');
  assert.equal(render('Alpha'), '');
  assert.match(render('Beta'), /Beta.*is disconnected\. These are\s+its historical records\./);
});
