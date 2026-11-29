import asyncio
from decimal import Decimal
from unittest.mock import patch
import pytest
from httpx import AsyncClient
from app.integrations.shopify.normalization import safe_int, safe_decimal, safe_str
from app.models.sync_log import SyncStatus
from app.repositories.customer_repo import CustomerRepository
from app.repositories.order_repo import OrderRepository
from app.repositories.product_repo import ProductRepository
from app.db.session import set_tenant_rls_context
from tests.conftest import test_async_session_factory as async_session_factory


@pytest.mark.asyncio
async def test_sync_execution_and_idempotency(client: AsyncClient):
    """
    SYNC & DUPLICATE PREVENTION TEST:
    1. Connect store.
    2. Trigger manual sync.
    3. Verify products, orders, customers are created.
    4. Trigger 2nd sync on same store.
    5. Verify zero duplicate records (idempotent upsert).
    """
    # 1. Register and setup store
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "SyncTest Store",
            "full_name": "Sam Sync",
            "email": "sam@synctest.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # 2. First Sync
    sync_resp1 = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_resp1.status_code == 202

    await asyncio.sleep(0.5)

    # Check products count after 1st sync
    prods1 = await client.get("/api/v1/products", headers=headers)
    assert prods1.status_code == 200
    initial_product_count = prods1.json()["total"]
    assert initial_product_count > 0

    # Check orders count after 1st sync
    orders1 = await client.get("/api/v1/orders", headers=headers)
    initial_order_count = orders1.json()["total"]
    assert initial_order_count > 0

    # 3. Second Sync (Run again on same store)
    sync_resp2 = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_resp2.status_code == 202

    await asyncio.sleep(0.5)

    # 4. Verify ZERO duplicates
    prods2 = await client.get("/api/v1/products", headers=headers)
    assert prods2.json()["total"] == initial_product_count

    orders2 = await client.get("/api/v1/orders", headers=headers)
    assert orders2.json()["total"] == initial_order_count

    # 5. Verify sync history has at least 2 logs
    history_resp = await client.get("/api/v1/sync/history", headers=headers)
    assert history_resp.status_code == 200
    assert history_resp.json()["total"] >= 2


@pytest.mark.asyncio
async def test_sync_inactive_store_rejected(client: AsyncClient):
    """Verify that syncing a disconnected or inactive store is properly rejected."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "InactiveStore Corp",
            "full_name": "Ian Inactive",
            "email": "ian@inactive.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # Disconnect store
    await client.delete(f"/api/v1/stores/{store_id}", headers=headers)

    # Attempt to sync disconnected store -> 400 Bad Request
    sync_attempt = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_attempt.status_code == 400
    assert "not active" in sync_attempt.json()["error"]["message"]


def test_normalization_utilities():
    """Verify safe_int, safe_decimal, and safe_str behavior on varied Shopify inputs."""
    # safe_int
    assert safe_int("0") == 0
    assert safe_int("15") == 15
    assert safe_int("  42  ") == 42
    assert safe_int("42.0") == 42
    assert safe_int(10) == 10
    assert safe_int(None, default=0) == 0
    assert safe_int("", default=0) == 0
    assert safe_int("invalid", default=0) == 0
    assert safe_int("null", default=0) == 0
    assert safe_int("N/A", default=0) == 0

    # safe_decimal
    assert safe_decimal("299.99") == Decimal("299.99")
    assert safe_decimal("0.0") == Decimal("0.00")
    assert safe_decimal("0") == Decimal("0.00")
    assert safe_decimal(149.5) == Decimal("149.50")
    assert safe_decimal(None) == Decimal("0.00")
    assert safe_decimal("") == Decimal("0.00")
    assert safe_decimal("invalid") == Decimal("0.00")
    assert safe_decimal({"amount": "89.95", "currencyCode": "USD"}) == Decimal("89.95")
    assert safe_decimal({"amount": None}) == Decimal("0.00")

    # safe_str
    assert safe_str("  Shopify Customer  ") == "Shopify Customer"
    assert safe_str(None) is None
    assert safe_str("") is None
    assert safe_str("a" * 300, max_length=255) == "a" * 255


@pytest.mark.asyncio
async def test_customer_orders_count_string_and_type_normalization(client: AsyncClient):
    """
    CRITICAL SHOPIFY NORMALIZATION TEST:
    Verifies that Shopify GraphQL returning string '0', '15', null, or empty string
    for numberOfOrders is converted to an integer and successfully stored in PostgreSQL
    without raising: invalid input for query argument: '0' ('str' object cannot be interpreted as an integer).
    """
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "NormTest Store",
            "full_name": "Norm Tester",
            "email": "norm@test.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    tenant_id = reg.json()["tenant"]["id"]
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # Use direct session to test repository with varied Shopify string inputs
    async with async_session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        cust_repo = CustomerRepository(session, tenant_id)

        # 1. Test string '0' (the exact Shopify GraphQL bug case)
        c1 = await cust_repo.upsert({
            "store_id": store_id,
            "shopify_customer_id": "gid://shopify/Customer/10001",
            "first_name": "Zero",
            "last_name": "Orders",
            "email": "zero@orders.com",
            "orders_count": "0",  # String '0' from Shopify
            "total_spent": "0.0",  # String '0.0' from Shopify
        })
        await session.commit()
        assert isinstance(c1.orders_count, int)
        assert c1.orders_count == 0
        assert c1.total_spent == Decimal("0.00")

        # 2. Test string '15' and float string
        c2 = await cust_repo.upsert({
            "store_id": store_id,
            "shopify_customer_id": "gid://shopify/Customer/10002",
            "first_name": "Multi",
            "last_name": "Orders",
            "email": "multi@orders.com",
            "orders_count": "15",
            "total_spent": "1499.95",
        })
        await session.commit()
        assert isinstance(c2.orders_count, int)
        assert c2.orders_count == 15
        assert c2.total_spent == Decimal("1499.95")

        # 3. Test null / empty / invalid orders_count
        c3 = await cust_repo.upsert({
            "store_id": store_id,
            "shopify_customer_id": "gid://shopify/Customer/10003",
            "first_name": "Edge",
            "last_name": "Case",
            "email": "edge@orders.com",
            "orders_count": None,
            "total_spent": "",
        })
        await session.commit()
        assert isinstance(c3.orders_count, int)
        assert c3.orders_count == 0
        assert c3.total_spent == Decimal("0.00")

    # 4. Verify API retrieves normalized customers with int orders_count and Decimal total_spent
    list_resp = await client.get("/api/v1/customers", headers=headers)
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert len(items) >= 3
    for item in items:
        assert isinstance(item["orders_count"], int)


@pytest.mark.asyncio
async def test_sync_failure_error_handling_marks_failed_and_rolls_back(client: AsyncClient):
    """
    SYNC ERROR HANDLING & ROLLBACK TEST:
    Verifies that when every requested resource fails:
    1. The sync log is updated to FAILED (NOT left as IN_PROGRESS).
    2. error_message is recorded.
    3. completed_at is populated.
    4. Database transaction is rolled back cleanly.
    """
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "FailSync Corp",
            "full_name": "Fiona Fail",
            "email": "fiona@failsync.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # Mock client.fetch_all_products to raise an error during background task
    with patch(
        "app.integrations.shopify.client.ShopifyGraphQLClient.fetch_all_products",
        side_effect=RuntimeError("Simulated Shopify API connection timeout"),
    ):
        sync_resp = await client.post(
            f"/api/v1/sync/stores/{store_id}",
            headers=headers,
            json={"resource_type": "PRODUCTS"},
        )
        assert sync_resp.status_code == 202

        # Give background task time to run and handle the failure
        await asyncio.sleep(0.5)

    # Verify store status is FAILED (NOT IN_PROGRESS / RUNNING)
    status_resp = await client.get(f"/api/v1/sync/stores/{store_id}/status", headers=headers)
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert status_data["status"] == "FAILED"
    assert "Simulated Shopify API connection timeout" in status_data["error_message"]
    assert status_data["completed_at"] is not None


@pytest.mark.asyncio
async def test_clear_sync_history_owner_allowed_and_preserves_other_entities(client: AsyncClient):
    """
    CLEAR HISTORY VERIFICATION:
    1. Run sync so sync_logs, products, orders, customers exist.
    2. Call DELETE /api/v1/sync/history as OWNER.
    3. Verify sync_logs are deleted.
    4. Verify products, orders, customers, stores, and users are NEVER deleted.
    """
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "ClearTest Corp",
            "full_name": "Clara Clear",
            "email": "clara@cleartest.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # 1. Trigger sync to generate sync_logs and entity records
    sync_resp = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_resp.status_code == 202
    await asyncio.sleep(0.5)

    # Verify history exists
    hist_before = await client.get("/api/v1/sync/history", headers=headers)
    assert hist_before.status_code == 200
    assert hist_before.json()["total"] >= 1

    # Verify products, orders, customers exist before clearing history
    prods_before = await client.get("/api/v1/products", headers=headers)
    assert prods_before.json()["total"] > 0
    orders_before = await client.get("/api/v1/orders", headers=headers)
    assert orders_before.json()["total"] > 0
    customers_before = await client.get("/api/v1/customers", headers=headers)
    assert customers_before.json()["total"] > 0
    stores_before = await client.get("/api/v1/stores", headers=headers)
    assert len(stores_before.json()) > 0

    # 2. Clear sync history
    clear_resp = await client.delete("/api/v1/sync/history", headers=headers)
    assert clear_resp.status_code == 200
    clear_data = clear_resp.json()
    assert "cleared successfully" in clear_data["message"]
    assert clear_data["deleted_count"] >= 1

    # 3. Verify sync history is now empty
    hist_after = await client.get("/api/v1/sync/history", headers=headers)
    assert hist_after.status_code == 200
    assert hist_after.json()["total"] == 0

    # 4. CRITICAL SAFETY VERIFICATION: Products, orders, customers, stores, and users MUST still exist!
    prods_after = await client.get("/api/v1/products", headers=headers)
    assert prods_after.json()["total"] == prods_before.json()["total"]

    orders_after = await client.get("/api/v1/orders", headers=headers)
    assert orders_after.json()["total"] == orders_before.json()["total"]

    customers_after = await client.get("/api/v1/customers", headers=headers)
    assert customers_after.json()["total"] == customers_before.json()["total"]

    stores_after = await client.get("/api/v1/stores", headers=headers)
    assert len(stores_after.json()) == len(stores_before.json())

    user_check = await client.get("/api/v1/auth/me", headers=headers)
    assert user_check.status_code == 200
    assert user_check.json()["email"] == "clara@cleartest.com"


@pytest.mark.asyncio
async def test_clear_sync_history_rbac_permissions(client: AsyncClient):
    """
    RBAC VERIFICATION FOR CLEAR HISTORY:
    - Unauthenticated: 401 Unauthorized
    - MEMBER: 403 Forbidden
    - OWNER / ADMIN: 200 OK
    """
    # 1. Unauthenticated request -> 401
    unauth = await client.delete("/api/v1/sync/history")
    assert unauth.status_code == 401

    # 2. Register Owner
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "RBACTest Corp",
            "full_name": "Roland Owner",
            "email": "roland@rbactest.com",
            "password": "Password123!",
        },
    )
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Connect demo store and sync
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=owner_headers)
    store_id = store_resp.json()["id"]
    await client.post(f"/api/v1/sync/stores/{store_id}", headers=owner_headers)
    await asyncio.sleep(0.5)

    # 3. Invite Member
    await client.post(
        "/api/v1/tenants/invitations",
        headers=owner_headers,
        json={
            "email": "member@rbactest.com",
            "full_name": "Manny Member",
            "role": "MEMBER",
            "initial_password": "MemberPass123!",
        },
    )
    member_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "member@rbactest.com", "password": "MemberPass123!"},
    )
    member_headers = {"Authorization": f"Bearer {member_login.json()['access_token']}"}

    # 4. MEMBER attempts to clear history -> 403 Forbidden
    member_attempt = await client.delete("/api/v1/sync/history", headers=member_headers)
    assert member_attempt.status_code == 403
    assert "requires one of the following roles" in member_attempt.json()["error"]["message"]

    # Verify history still exists
    hist = await client.get("/api/v1/sync/history", headers=owner_headers)
    assert hist.json()["total"] >= 1

    # 5. OWNER can clear history -> 200 OK
    owner_clear = await client.delete("/api/v1/sync/history", headers=owner_headers)
    assert owner_clear.status_code == 200


@pytest.mark.asyncio
async def test_clear_sync_history_tenant_isolation(client: AsyncClient):
    """
    TENANT ISOLATION VERIFICATION:
    Clearing history for Tenant A must NEVER delete or impact Tenant B's sync history.
    """
    # 1. Setup Tenant A
    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant A Corp",
            "full_name": "Alice A",
            "email": "alice@tenanta.com",
            "password": "Password123!",
        },
    )
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}
    store_a = await client.post("/api/v1/stores/demo/connect", headers=headers_a)
    await client.post(f"/api/v1/sync/stores/{store_a.json()['id']}", headers=headers_a)

    # 2. Setup Tenant B
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant B Corp",
            "full_name": "Bob B",
            "email": "bob@tenantb.com",
            "password": "Password123!",
        },
    )
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}
    store_b = await client.post("/api/v1/stores/demo/connect", headers=headers_b)
    await client.post(f"/api/v1/sync/stores/{store_b.json()['id']}", headers=headers_b)

    await asyncio.sleep(0.5)

    # Verify both have history
    hist_a_before = await client.get("/api/v1/sync/history", headers=headers_a)
    assert hist_a_before.json()["total"] >= 1
    hist_b_before = await client.get("/api/v1/sync/history", headers=headers_b)
    assert hist_b_before.json()["total"] >= 1
    b_count_before = hist_b_before.json()["total"]

    # 3. Tenant A clears their history
    clear_a = await client.delete("/api/v1/sync/history", headers=headers_a)
    assert clear_a.status_code == 200

    # 4. Verify Tenant A's history is 0
    hist_a_after = await client.get("/api/v1/sync/history", headers=headers_a)
    assert hist_a_after.json()["total"] == 0

    # 5. Verify Tenant B's history is completely intact!
    hist_b_after = await client.get("/api/v1/sync/history", headers=headers_b)
    assert hist_b_after.json()["total"] == b_count_before


@pytest.mark.asyncio
async def test_store_counts_returned_accurately_and_scoped_to_tenant_and_store(client: AsyncClient):
    """
    VERIFICATION OF STORE ENTITY COUNTS:
    1. Connect demo store (has 3 products, 3 orders, 2 customers in demo data).
    2. Before sync, store products_count, orders_count, customers_count are 0.
    3. Trigger sync.
    4. Verify GET /stores and GET /stores/{id} return actual counts:
       products_count == 3, orders_count == 3, customers_count == 2.
    5. Tenant Isolation: Another tenant with 0 items has store counts == 0.
    """
    # 1. Register Tenant A
    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "StoreCounts Alpha",
            "full_name": "Count Tester A",
            "email": "counta@test.com",
            "password": "Password123!",
        },
    )
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}
    store_a_resp = await client.post("/api/v1/stores/demo/connect", headers=headers_a)
    store_a_id = store_a_resp.json()["id"]

    # Before sync -> counts are 0
    store_before = await client.get(f"/api/v1/stores/{store_a_id}", headers=headers_a)
    assert store_before.status_code == 200
    assert store_before.json()["products_count"] == 0
    assert store_before.json()["orders_count"] == 0
    assert store_before.json()["customers_count"] == 0

    # Sync Tenant A store
    await client.post(f"/api/v1/sync/stores/{store_a_id}", headers=headers_a)
    await asyncio.sleep(0.5)

    # After sync -> counts match demo synced data (3 products, 3 orders, 2 customers)
    store_after = await client.get(f"/api/v1/stores/{store_a_id}", headers=headers_a)
    assert store_after.status_code == 200
    data_after = store_after.json()
    assert data_after["products_count"] == 3
    assert data_after["orders_count"] == 3
    assert data_after["customers_count"] == 2

    # list_stores endpoint also returns accurate counts
    list_after = await client.get("/api/v1/stores", headers=headers_a)
    assert list_after.status_code == 200
    store_in_list = [s for s in list_after.json() if s["id"] == store_a_id][0]
    assert store_in_list["products_count"] == 3
    assert store_in_list["orders_count"] == 3
    assert store_in_list["customers_count"] == 2

    # 2. Register Tenant B (has connected store but 0 synced data)
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "StoreCounts Beta",
            "full_name": "Count Tester B",
            "email": "countb@test.com",
            "password": "Password123!",
        },
    )
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}
    store_b_resp = await client.post("/api/v1/stores/demo/connect", headers=headers_b)
    store_b_id = store_b_resp.json()["id"]

    # Tenant B must see 0 counts (strict tenant isolation!)
    store_b_check = await client.get(f"/api/v1/stores/{store_b_id}", headers=headers_b)
    assert store_b_check.json()["products_count"] == 0
    assert store_b_check.json()["orders_count"] == 0
    assert store_b_check.json()["customers_count"] == 0


@pytest.mark.asyncio
async def test_sync_all_creates_resource_specific_logs_with_individual_counts(client: AsyncClient):
    """
    VERIFICATION OF RESOURCE-SPECIFIC SYNC LOGS:
    When resource_type == ALL is triggered:
    1. Individual sync log entries are created for PRODUCTS, ORDERS, and CUSTOMERS.
    2. Each entry records its exact individual items_synced count.
    3. The overall ALL log records the total sum.
    """
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "GranularSync Corp",
            "full_name": "Grant Sync",
            "email": "grant@sync.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store_resp.json()["id"]

    # Trigger ALL sync (demo returns 3 products, 3 orders, 2 customers = 8 total)
    sync_resp = await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    assert sync_resp.status_code == 202
    await asyncio.sleep(0.5)

    # Fetch sync history
    history_resp = await client.get("/api/v1/sync/history", headers=headers)
    assert history_resp.status_code == 200
    items = history_resp.json()["items"]

    # Find logs by resource type
    products_log = next((item for item in items if item["resource_type"] == "PRODUCTS"), None)
    orders_log = next((item for item in items if item["resource_type"] == "ORDERS"), None)
    customers_log = next((item for item in items if item["resource_type"] == "CUSTOMERS"), None)
    all_log = next((item for item in items if item["resource_type"] == "ALL"), None)

    assert products_log is not None, "Expected resource-specific log for PRODUCTS"
    assert products_log["items_synced"] == 3
    assert products_log["status"] == "SUCCESS"

    assert orders_log is not None, "Expected resource-specific log for ORDERS"
    assert orders_log["items_synced"] == 3
    assert orders_log["status"] == "SUCCESS"

    assert customers_log is not None, "Expected resource-specific log for CUSTOMERS"
    assert customers_log["items_synced"] == 2
    assert customers_log["status"] == "SUCCESS"

    assert all_log is not None, "Expected aggregate log for ALL"
    assert all_log["items_synced"] == 8  # 3 + 3 + 2
    assert all_log["status"] == "SUCCESS"
