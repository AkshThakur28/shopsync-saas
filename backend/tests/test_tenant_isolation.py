import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_tenant_isolation_cross_tenant_store_access(client: AsyncClient):
    """
    CRITICAL SECURITY TEST:
    Verify that Tenant B cannot access, read, or modify Tenant A's store.
    """
    # 1. Register Tenant A
    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant A Corp",
            "full_name": "Owner A",
            "email": "owner_a@tenanta.com",
            "password": "Password123!",
        },
    )
    token_a = reg_a.json()["access_token"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # Connect demo store for Tenant A
    store_a_resp = await client.post("/api/v1/stores/demo/connect", headers=headers_a)
    assert store_a_resp.status_code == 201
    store_a_id = store_a_resp.json()["id"]

    # 2. Register Tenant B
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant B Corp",
            "full_name": "Owner B",
            "email": "owner_b@tenantb.com",
            "password": "Password123!",
        },
    )
    token_b = reg_b.json()["access_token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # 3. Tenant B attempts to fetch Tenant A's store directly
    attack_resp = await client.get(f"/api/v1/stores/{store_a_id}", headers=headers_b)
    # Must be 404 Not Found (or 403 Forbidden) - never leak Tenant A's store!
    assert attack_resp.status_code == 404

    # 4. Tenant B attempts to disconnect Tenant A's store
    delete_resp = await client.delete(f"/api/v1/stores/{store_a_id}", headers=headers_b)
    assert delete_resp.status_code == 404

    # 5. Tenant B's store list should be completely empty
    list_b_resp = await client.get("/api/v1/stores", headers=headers_b)
    assert list_b_resp.status_code == 200
    assert len(list_b_resp.json()) == 0


@pytest.mark.asyncio
async def test_tenant_isolation_products_and_orders(client: AsyncClient):
    """
    CRITICAL SECURITY TEST:
    Verify that synced products, orders, and customers of Tenant A
    are completely invisible to Tenant B.
    """
    # 1. Setup Tenant A and sync records
    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Store Alpha",
            "full_name": "Alice A",
            "email": "alice@alpha.com",
            "password": "Password123!",
        },
    )
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}
    store_a = await client.post("/api/v1/stores/demo/connect", headers=headers_a)
    store_a_id = store_a.json()["id"]

    # Trigger sync for Tenant A
    sync_resp = await client.post(f"/api/v1/sync/stores/{store_a_id}", headers=headers_a)
    assert sync_resp.status_code == 202

    # Give the background task a moment to complete
    import asyncio
    await asyncio.sleep(0.5)

    # Verify Tenant A has products
    prods_a = await client.get("/api/v1/products", headers=headers_a)
    assert prods_a.status_code == 200
    assert prods_a.json()["total"] > 0
    tenant_a_product_id = prods_a.json()["items"][0]["id"]

    # 2. Setup Tenant B
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Store Beta",
            "full_name": "Bob B",
            "email": "bob@beta.com",
            "password": "Password123!",
        },
    )
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

    # 3. Tenant B queries /products -> Must be 0
    prods_b = await client.get("/api/v1/products", headers=headers_b)
    assert prods_b.status_code == 200
    assert prods_b.json()["total"] == 0
    assert len(prods_b.json()["items"]) == 0

    # 4. Tenant B attempts direct access to Tenant A's product ID
    attack_prod = await client.get(f"/api/v1/products/{tenant_a_product_id}", headers=headers_b)
    assert attack_prod.status_code == 404

    # 5. Tenant B queries /orders -> Must be 0
    orders_b = await client.get("/api/v1/orders", headers=headers_b)
    assert orders_b.status_code == 200
    assert orders_b.json()["total"] == 0

    # 6. Tenant B queries /customers -> Must be 0
    cust_b = await client.get("/api/v1/customers", headers=headers_b)
    assert cust_b.status_code == 200
    assert cust_b.json()["total"] == 0

    # 7. Tenant B queries /dashboard/summary -> Must show 0 stores, 0 products, 0 orders
    dash_b = await client.get("/api/v1/dashboard/summary", headers=headers_b)
    assert dash_b.status_code == 200
    assert dash_b.json()["total_stores"] == 0
    assert dash_b.json()["total_products"] == 0
    assert dash_b.json()["total_orders"] == 0
    assert dash_b.json()["total_customers"] == 0
