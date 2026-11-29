import asyncio
import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_product_filters_and_details(client: AsyncClient):
    """Test product store filtering and single product detail lookup."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Product Filter Tenant",
            "full_name": "Filter Owner",
            "email": "owner@prodfilter.local",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Connect demo store
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    assert store_resp.status_code == 201
    store_id = store_resp.json()["id"]

    # Trigger sync to populate products
    sync_resp = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_resp.status_code == 202
    await asyncio.sleep(0.5)

    # 1. List all products
    all_prods = await client.get("/api/v1/products", headers=headers)
    assert all_prods.status_code == 200
    assert all_prods.json()["total"] >= 3
    first_product = all_prods.json()["items"][0]

    # 2. Filter by matching store_id
    store_prods = await client.get(f"/api/v1/products?store_id={store_id}", headers=headers)
    assert store_prods.status_code == 200
    assert store_prods.json()["total"] == all_prods.json()["total"]

    # 3. Filter by non-existent store_id returns empty list
    empty_prods = await client.get("/api/v1/products?store_id=non-existent-store-id", headers=headers)
    assert empty_prods.status_code == 200
    assert empty_prods.json()["total"] == 0
    assert len(empty_prods.json()["items"]) == 0

    # 4. Product details by ID
    prod_id = first_product["id"]
    detail_resp = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["id"] == prod_id
    assert detail["title"] == first_product["title"]
    assert detail["shopify_product_id"] == first_product["shopify_product_id"]
    assert detail["store_id"] == store_id
    assert "raw_data" in detail

    # 5. Invalid product ID returns 404
    bad_prod = await client.get("/api/v1/products/00000000-0000-0000-0000-000000000000", headers=headers)
    assert bad_prod.status_code == 404


@pytest.mark.asyncio
async def test_order_filters_search_and_fulfillment(client: AsyncClient):
    """Test order search, fulfillment status filtering, store scoping, and combined criteria."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Order Filter Tenant",
            "full_name": "Order Boss",
            "email": "boss@orderfilter.local",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    await asyncio.sleep(0.5)

    # 1. All orders
    all_orders = await client.get("/api/v1/orders", headers=headers)
    assert all_orders.status_code == 200
    assert all_orders.json()["total"] == 3

    # 2. Search by order number (#1042)
    search_num = await client.get("/api/v1/orders?search=1042", headers=headers)
    assert search_num.status_code == 200
    assert search_num.json()["total"] == 1
    assert search_num.json()["items"][0]["order_number"] == "#1042"

    # 3. Search by customer email
    search_email = await client.get("/api/v1/orders?search=james.wilson", headers=headers)
    assert search_email.status_code == 200
    assert search_email.json()["total"] == 1
    assert search_email.json()["items"][0]["email"] == "james.wilson@example.com"

    # 4. Fulfillment filter: FULFILLED (Must NEVER return UNFULFILLED)
    fulfilled = await client.get("/api/v1/orders?fulfillment_status=FULFILLED", headers=headers)
    assert fulfilled.status_code == 200
    assert fulfilled.json()["total"] == 1
    for order in fulfilled.json()["items"]:
        assert order["fulfillment_status"].upper() == "FULFILLED"

    # 5. Fulfillment filter: UNFULFILLED
    unfulfilled = await client.get("/api/v1/orders?fulfillment_status=UNFULFILLED", headers=headers)
    assert unfulfilled.status_code == 200
    assert unfulfilled.json()["total"] == 2
    for order in unfulfilled.json()["items"]:
        assert order["fulfillment_status"].upper() == "UNFULFILLED"

    # 6. Filter by store_id
    store_orders = await client.get(f"/api/v1/orders?store_id={store_id}", headers=headers)
    assert store_orders.status_code == 200
    assert store_orders.json()["total"] == 3

    # 7. Non-matching store_id
    no_store = await client.get("/api/v1/orders?store_id=dummy-store", headers=headers)
    assert no_store.status_code == 200
    assert no_store.json()["total"] == 0

    # 8. Combined filter: search + payment status + fulfillment + store
    combined = await client.get(
        f"/api/v1/orders?search=sarah&status=PAID&fulfillment_status=FULFILLED&store_id={store_id}",
        headers=headers,
    )
    assert combined.status_code == 200
    assert combined.json()["total"] == 1
    assert combined.json()["items"][0]["order_number"] == "#1042"


@pytest.mark.asyncio
async def test_customer_filters_repeat_and_high_value(client: AsyncClient):
    """Test customer search, repeat segmentation, high-spend threshold, and store filtering."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Customer Filter Tenant",
            "full_name": "CRM Lead",
            "email": "crm@customerfilter.local",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    await asyncio.sleep(0.5)

    # 1. Total customers
    all_cust = await client.get("/api/v1/customers", headers=headers)
    assert all_cust.status_code == 200
    assert all_cust.json()["total"] == 2

    # 2. Search by name
    search_name = await client.get("/api/v1/customers?search=Sarah", headers=headers)
    assert search_name.status_code == 200
    assert search_name.json()["total"] == 1
    assert search_name.json()["items"][0]["first_name"] == "Sarah"

    # 3. Repeat customers (min_orders=3)
    repeat_cust = await client.get("/api/v1/customers?min_orders=3", headers=headers)
    assert repeat_cust.status_code == 200
    assert repeat_cust.json()["total"] == 1
    assert repeat_cust.json()["items"][0]["orders_count"] >= 3
    assert repeat_cust.json()["items"][0]["first_name"] == "Sarah"

    # 4. Repeat customers (min_orders=5 -> 0 matching)
    no_repeat = await client.get("/api/v1/customers?min_orders=5", headers=headers)
    assert no_repeat.status_code == 200
    assert no_repeat.json()["total"] == 0

    # 5. High spend customers: min_spent=1000 -> 0 matching
    high_spend_1k = await client.get("/api/v1/customers?min_spent=1000", headers=headers)
    assert high_spend_1k.status_code == 200
    assert high_spend_1k.json()["total"] == 0

    # 6. High spend customers: min_spent=500 -> Sarah ($649.97) matches
    high_spend_500 = await client.get("/api/v1/customers?min_spent=500", headers=headers)
    assert high_spend_500.status_code == 200
    assert high_spend_500.json()["total"] == 1
    assert float(high_spend_500.json()["items"][0]["total_spent"]) >= 500.0

    # 7. Store filter
    store_cust = await client.get(f"/api/v1/customers?store_id={store_id}", headers=headers)
    assert store_cust.status_code == 200
    assert store_cust.json()["total"] == 2

    # 8. Combined criteria: search + min_orders + store
    comb_cust = await client.get(
        f"/api/v1/customers?search=connor&min_orders=3&store_id={store_id}",
        headers=headers,
    )
    assert comb_cust.status_code == 200
    assert comb_cust.json()["total"] == 1


@pytest.mark.asyncio
async def test_sync_history_store_filtering(client: AsyncClient):
    """Test sync history store_id query parameter filtering."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Sync History Filter Tenant",
            "full_name": "Sync Lead",
            "email": "lead@synchistory.local",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    await asyncio.sleep(0.5)

    # 1. Unfiltered sync history
    history = await client.get("/api/v1/sync/history", headers=headers)
    assert history.status_code == 200
    assert history.json()["total"] >= 1

    # 2. Filtered by valid store_id
    store_hist = await client.get(f"/api/v1/sync/history?store_id={store_id}", headers=headers)
    assert store_hist.status_code == 200
    assert store_hist.json()["total"] == history.json()["total"]
    for item in store_hist.json()["items"]:
        assert item["store_id"] == store_id

    # 3. Filtered by non-existent store_id
    empty_hist = await client.get("/api/v1/sync/history?store_id=fake-store-uuid", headers=headers)
    assert empty_hist.status_code == 200
    assert empty_hist.json()["total"] == 0
    assert len(empty_hist.json()["items"]) == 0
