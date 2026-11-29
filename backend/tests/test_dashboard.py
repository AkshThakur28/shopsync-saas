import asyncio
import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_dashboard_metrics_and_activity(client: AsyncClient):
    """
    Verify dashboard API outputs real aggregated metrics and recent activity feeds.
    """
    # 1. Register Tenant
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Horizon Retail",
            "full_name": "Hannah Horizon",
            "email": "hannah@horizon.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Initial dashboard check (all zero)
    summary_pre = await client.get("/api/v1/dashboard/summary", headers=headers)
    assert summary_pre.status_code == 200
    assert summary_pre.json()["total_stores"] == 0
    assert float(summary_pre.json()["total_revenue"]) == 0.0

    # 2. Connect store & sync
    store = await client.post("/api/v1/stores/demo/connect", headers=headers)
    store_id = store.json()["id"]
    await client.post(f"/api/v1/sync/stores/{store_id}", headers=headers)
    await asyncio.sleep(0.5)

    # 3. Post-sync dashboard check (populated metrics)
    summary_post = await client.get("/api/v1/dashboard/summary", headers=headers)
    assert summary_post.status_code == 200
    data = summary_post.json()
    assert data["total_stores"] == 1
    assert data["total_products"] > 0
    assert data["total_orders"] > 0
    assert float(data["total_revenue"]) > 0.0

    # 4. Check recent orders feed
    recent_orders = await client.get("/api/v1/dashboard/recent-orders", headers=headers)
    assert recent_orders.status_code == 200
    orders_list = recent_orders.json()
    assert len(orders_list) > 0
    assert "order_number" in orders_list[0]

    # 5. Check sync activity feed
    activity = await client.get("/api/v1/dashboard/sync-activity", headers=headers)
    assert activity.status_code == 200
    activity_list = activity.json()
    assert len(activity_list) > 0
    assert activity_list[0]["status"] == "SUCCESS"
