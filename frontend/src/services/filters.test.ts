import test from 'node:test';
import assert from 'node:assert/strict';
import { productsService } from './products.service';
import { ordersService } from './orders.service';
import { customersService } from './customers.service';

test('productsService.listProducts serializes store_id and filters properly', async () => {
  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: string | URL | Request) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        items: [],
        total: 0,
        page: 1,
        page_size: 8,
        total_pages: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    await productsService.listProducts(
      { search: 'Chair', status: 'ACTIVE', storeId: 'store_123', page: 1, pageSize: 8 },
      'api'
    );
    const parsed = new URL(capturedUrl);
    assert.equal(parsed.searchParams.get('search'), 'Chair');
    assert.equal(parsed.searchParams.get('status'), 'ACTIVE');
    assert.equal(parsed.searchParams.get('store_id'), 'store_123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('productsService.getProduct returns single mapped product in sample and api modes', async () => {
  // Sample mode
  const sampleProduct = await productsService.getProduct('prd_01', 'sample');
  assert.ok(sampleProduct);
  assert.equal(sampleProduct.id, 'prd_01');

  // API mode
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        id: 'p_api_1',
        tenant_id: 't_1',
        store_id: 's_1',
        shopify_product_id: 'gid://shopify/Product/99',
        title: 'Nordic Lamp',
        handle: 'nordic-lamp',
        vendor: 'Nordic Co',
        product_type: 'Lighting',
        status: 'ACTIVE',
        variants_count: 2,
        raw_data: { price: 145, currency: 'USD' },
        created_at: '2026-11-28T00:00:00Z',
        updated_at: '2026-11-28T00:00:00Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  try {
    const apiProduct = await productsService.getProduct('p_api_1', 'api');
    assert.ok(apiProduct);
    assert.equal(apiProduct.title, 'Nordic Lamp');
    assert.equal(apiProduct.price, 145);
    assert.equal(apiProduct.currency, 'USD');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ordersService.listOrders serializes search, fulfillment_status, and store_id', async () => {
  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: string | URL | Request) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        items: [],
        total: 0,
        page: 1,
        page_size: 8,
        total_pages: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    await ordersService.listOrders(
      {
        search: '#1042',
        paymentStatus: 'PAID',
        fulfillmentStatus: 'FULFILLED',
        storeId: 'store_99',
        page: 1,
        pageSize: 8,
      },
      'api'
    );
    const parsed = new URL(capturedUrl);
    assert.equal(parsed.searchParams.get('search'), '#1042');
    assert.equal(parsed.searchParams.get('status'), 'PAID');
    assert.equal(parsed.searchParams.get('fulfillment_status'), 'FULFILLED');
    assert.equal(parsed.searchParams.get('store_id'), 'store_99');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customersService.listCustomers serializes segments and store_id', async () => {
  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: string | URL | Request) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        items: [],
        total: 0,
        page: 1,
        page_size: 8,
        total_pages: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    // REPEAT segment
    await customersService.listCustomers(
      { search: 'alice', storeId: 'store_abc', minOrders: 'REPEAT', page: 1, pageSize: 8 },
      'api'
    );
    let parsed = new URL(capturedUrl);
    assert.equal(parsed.searchParams.get('search'), 'alice');
    assert.equal(parsed.searchParams.get('store_id'), 'store_abc');
    assert.equal(parsed.searchParams.get('min_orders'), '3');
    assert.equal(parsed.searchParams.get('min_spent'), null);

    // HIGH_VALUE segment
    await customersService.listCustomers(
      { storeId: 'ALL', minOrders: 'HIGH_VALUE', page: 1, pageSize: 8 },
      'api'
    );
    parsed = new URL(capturedUrl);
    assert.equal(parsed.searchParams.get('min_spent'), '1000');
    assert.equal(parsed.searchParams.get('min_orders'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
