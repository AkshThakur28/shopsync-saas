"""Regression tests for issues found in the pre-submission engineering review."""
import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from app.core.config import Settings, settings
from app.core.encryption import decrypt_token
from app.core.security import create_access_token
from app.db.session import set_tenant_rls_context
from app.integrations.shopify.oauth import (
    ShopifyOAuthError,
    generate_oauth_state,
    validate_oauth_state,
    verify_shopify_hmac,
)
from app.models import (
    Customer,
    Order,
    Product,
    ShopifyStore,
    SyncLog,
    SyncResourceType,
    SyncStatus,
    Tenant,
)
from tests.conftest import test_async_session_factory as session_factory

PASSWORD = "Password123!"
CLIENT = "app.integrations.shopify.client.ShopifyGraphQLClient"


async def register(client: AsyncClient, name: str) -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": name,
            "full_name": f"{name} Owner",
            "email": f"owner@{name.lower()}.com",
            "password": PASSWORD,
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    body["headers"] = {"Authorization": f"Bearer {body['access_token']}"}
    return body


async def add_member(client: AsyncClient, owner: dict, email: str, role: str) -> dict:
    resp = await client.post(
        "/api/v1/tenants/members",
        headers=owner["headers"],
        json={"full_name": "Team Member", "email": email, "password": PASSWORD, "role": role},
    )
    assert resp.status_code == 201
    login = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    return {
        "user_id": resp.json()["user_id"],
        "headers": {"Authorization": f"Bearer {login.json()['access_token']}"},
    }


async def invite(client: AsyncClient, headers: dict, email: str, role: str = "MEMBER") -> str:
    captured = {}

    def capture(recipient_email, tenant_name, raw_token, role):
        captured["token"] = raw_token

    with patch("app.services.tenant_service.send_invitation_email", side_effect=capture):
        resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=headers,
            json={"email": email, "role": role},
        )
    assert resp.status_code == 201
    return captured["token"]


# --- Authorization -------------------------------------------------------------


READ_ENDPOINTS = [
    "/stores",
    "/products",
    "/orders",
    "/customers",
    "/dashboard/summary",
    "/dashboard/recent-orders",
    "/dashboard/sales-trend",
    "/dashboard/sync-activity",
    "/sync/history",
    "/tenants/current",
    "/tenants/members",
    "/auth/me",
]


async def test_removed_member_token_is_rejected_on_every_read_endpoint(client: AsyncClient):
    owner = await register(client, "Revoke")
    member = await add_member(client, owner, "member@revoke.com", "MEMBER")
    for path in READ_ENDPOINTS:
        resp = await client.get(f"/api/v1{path}", headers=member["headers"])
        assert resp.status_code == 200, path

    removed = await client.delete(
        f"/api/v1/tenants/members/{member['user_id']}", headers=owner["headers"]
    )
    assert removed.status_code == 200
    for path in READ_ENDPOINTS:
        resp = await client.get(f"/api/v1{path}", headers=member["headers"])
        assert resp.status_code == 403, path


async def test_token_for_a_tenant_the_user_never_joined_is_rejected(client: AsyncClient):
    """Even a correctly signed token cannot select an arbitrary tenant."""
    owner_a = await register(client, "ForgeA")
    owner_b = await register(client, "ForgeB")
    forged = create_access_token(
        {"sub": owner_b["user"]["id"], "tenant_id": owner_a["tenant"]["id"], "role": "OWNER"}
    )
    headers = {"Authorization": f"Bearer {forged}"}
    assert (await client.get("/api/v1/products", headers=headers)).status_code == 403


async def test_suspended_tenant_is_locked_out(client: AsyncClient):
    owner = await register(client, "Suspended")
    async with session_factory() as session:
        await session.execute(
            update(Tenant).where(Tenant.id == owner["tenant"]["id"]).values(status="SUSPENDED")
        )
        await session.commit()
    assert (await client.get("/api/v1/stores", headers=owner["headers"])).status_code == 403
    login = await client.post(
        "/api/v1/auth/login", json={"email": "owner@suspended.com", "password": PASSWORD}
    )
    assert login.status_code == 403


async def test_admin_cannot_create_admin_through_adaptive_invitation_route(client: AsyncClient):
    owner = await register(client, "Escalate")
    admin = await add_member(client, owner, "admin@escalate.com", "ADMIN")
    resp = await client.post(
        "/api/v1/tenants/invitations",
        headers=admin["headers"],
        json={
            "email": "second-admin@escalate.com",
            "full_name": "Second Admin",
            "role": "ADMIN",
            "initial_password": PASSWORD,
        },
    )
    assert resp.status_code == 403


async def test_adaptive_invitation_cannot_attach_another_tenants_user(client: AsyncClient):
    await register(client, "Victim")
    attacker = await register(client, "Attacker")
    resp = await client.post(
        "/api/v1/tenants/invitations",
        headers=attacker["headers"],
        json={
            "email": "owner@victim.com",
            "full_name": "Anyone",
            "role": "MEMBER",
            "initial_password": "Different123!",
        },
    )
    assert resp.status_code == 400


async def test_adaptive_invitation_validates_input(client: AsyncClient):
    owner = await register(client, "Validate")
    resp = await client.post(
        "/api/v1/tenants/invitations", headers=owner["headers"], json={"email": "not-an-email"}
    )
    assert resp.status_code == 422


@pytest.mark.parametrize("path", ["/tenants/members/{id}/role", "/users/{id}/role"])
async def test_owner_cannot_demote_self_through_role_routes(client: AsyncClient, path: str):
    owner = await register(client, "LastOwner")
    resp = await client.patch(
        f"/api/v1{path.format(id=owner['user']['id'])}",
        headers=owner["headers"],
        json={"role": "MEMBER"},
    )
    assert resp.status_code == 400


async def test_unauthenticated_response_carries_www_authenticate(client: AsyncClient):
    resp = await client.get("/api/v1/products")
    assert resp.status_code == 401
    assert resp.headers["WWW-Authenticate"] == "Bearer"


# --- Invitations across tenants ----------------------------------------------------


async def test_invitation_never_replaces_an_existing_accounts_password(client: AsyncClient):
    existing = await register(client, "Existing")
    inviter = await register(client, "Inviter")
    token = await invite(client, inviter["headers"], "owner@existing.com")

    details = await client.get(f"/api/v1/auth/invitations/{token}")
    assert details.json()["account_exists"] is True

    body = {"token": token, "full_name": "Renamed", "password": "AttackerChosen123!"}
    assert (await client.post("/api/v1/auth/invitations/accept", json=body)).status_code == 401

    body["password"] = PASSWORD
    accepted = await client.post("/api/v1/auth/invitations/accept", json=body)
    assert accepted.status_code == 200
    # The token opens the inviting workspace, and the account itself is unchanged.
    assert accepted.json()["tenant"]["id"] == inviter["tenant"]["id"]
    assert accepted.json()["user"]["full_name"] == existing["user"]["full_name"]


async def test_switch_tenant_requires_membership(client: AsyncClient):
    home = await register(client, "Home")
    other = await register(client, "Other")
    stranger = await register(client, "Stranger")
    token = await invite(client, other["headers"], "owner@home.com")
    await client.post(
        "/api/v1/auth/invitations/accept",
        json={"token": token, "full_name": "Home Owner", "password": PASSWORD},
    )

    login = await client.post(
        "/api/v1/auth/login", json={"email": "owner@home.com", "password": PASSWORD}
    )
    assert login.json()["tenant"]["id"] == home["tenant"]["id"]
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    switched = await client.post(
        "/api/v1/auth/switch-tenant", headers=headers, json={"tenant_id": other["tenant"]["id"]}
    )
    assert switched.status_code == 200
    assert switched.json()["role"] == "MEMBER"

    denied = await client.post(
        "/api/v1/auth/switch-tenant", headers=headers, json={"tenant_id": stranger["tenant"]["id"]}
    )
    assert denied.status_code == 403


async def test_failed_email_leaves_no_invitation_behind(client: AsyncClient):
    owner = await register(client, "NoMail")
    with patch(
        "app.services.tenant_service.send_invitation_email", side_effect=RuntimeError("down")
    ):
        resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner["headers"],
            json={"email": "x@nomail.com", "role": "MEMBER"},
        )
    assert resp.status_code == 400
    await invite(client, owner["headers"], "x@nomail.com")  # not blocked as a duplicate


# --- Shopify OAuth -------------------------------------------------------------------

SECRET = "unit-test-client-secret"
SHOP = "oauth-unit-test.myshopify.com"


@pytest.fixture
def shopify_app(monkeypatch):
    monkeypatch.setattr(settings, "SHOPIFY_CLIENT_ID", "unit-test-client-id")
    monkeypatch.setattr(settings, "SHOPIFY_CLIENT_SECRET", SECRET)


def signed(**params: str) -> dict:
    message = "&".join(f"{k}={params[k]}" for k in sorted(params))
    digest = hmac.new(SECRET.encode(), message.encode(), hashlib.sha256).hexdigest()
    return {**params, "hmac": digest}


async def start_oauth(client: AsyncClient, headers: dict) -> str:
    resp = await client.post("/api/v1/stores/shopify/connect", headers=headers, json={"shop": SHOP})
    assert resp.status_code == 200
    query = parse_qs(urlparse(resp.json()["authorization_url"]).query)
    assert query["scope"] == [settings.SHOPIFY_SCOPES]
    return query["state"][0]


async def callback(client: AsyncClient, **params: str):
    return await client.get("/api/v1/stores/shopify/callback", params=signed(**params))


def redirect_query(resp) -> dict:
    assert resp.status_code == 302
    target = urlparse(resp.headers["location"])
    assert resp.headers["location"].startswith(settings.FRONTEND_URL)
    assert target.path == "/stores"
    return {k: v[0] for k, v in parse_qs(target.query).items()}


async def test_oauth_callback_stores_encrypted_token_for_the_right_tenant(
    client: AsyncClient, shopify_app
):
    owner = await register(client, "OauthOk")
    other = await register(client, "OauthOther")
    state = await start_oauth(client, owner["headers"])
    with patch(
        "app.api.routes.stores.exchange_code_for_token",
        return_value={"access_token": "shpat_synthetic", "scope": "read_products"},
    ):
        resp = await callback(client, shop=SHOP, code="abc", state=state, timestamp="1")
    assert redirect_query(resp) == {"shopify_status": "connected", "shop": SHOP}

    async with session_factory() as session:
        await set_tenant_rls_context(session, owner["tenant"]["id"])
        store = (await session.execute(select(ShopifyStore))).scalars().one()
    assert "shpat_synthetic" not in store.access_token_encrypted
    assert decrypt_token(store.access_token_encrypted) == "shpat_synthetic"

    listed = await client.get("/api/v1/stores", headers=owner["headers"])
    assert [s["shop_domain"] for s in listed.json()] == [SHOP]
    assert "token" not in listed.text
    assert (await client.get("/api/v1/stores", headers=other["headers"])).json() == []

    # Reconnecting updates the same row
    state = await start_oauth(client, owner["headers"])
    with patch(
        "app.api.routes.stores.exchange_code_for_token",
        return_value={"access_token": "shpat_rotated", "scope": "read_products"},
    ):
        await callback(client, shop=SHOP, code="abc", state=state)
    assert len((await client.get("/api/v1/stores", headers=owner["headers"])).json()) == 1


async def test_oauth_callback_rejects_bad_signature_state_and_shop(
    client: AsyncClient, shopify_app
):
    owner = await register(client, "OauthBad")
    state = await start_oauth(client, owner["headers"])
    url = "/api/v1/stores/shopify/callback"

    tampered = {**signed(shop=SHOP, code="abc", state=state), "code": "evil"}
    assert (await client.get(url, params=tampered)).status_code == 400
    non_ascii = {"shop": SHOP, "code": "a", "state": state, "hmac": "é"}
    assert (await client.get(url, params=non_ascii)).status_code == 400
    # An access token is signed with the same key but is not OAuth state
    resp = await callback(client, shop=SHOP, code="abc", state=owner["access_token"])
    assert resp.status_code == 400
    resp = await callback(client, shop="other.myshopify.com", code="abc", state=state)
    assert resp.status_code == 400


async def test_oauth_callback_fails_closed_without_client_secret(client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "SHOPIFY_CLIENT_SECRET", "")
    assert verify_shopify_hmac(signed(shop=SHOP), "") is False
    resp = await callback(client, shop=SHOP, code="abc", state="x")
    assert resp.status_code == 400


async def test_oauth_callback_rechecks_permission(client: AsyncClient, shopify_app):
    owner = await register(client, "OauthRole")
    admin = await add_member(client, owner, "admin@oauthrole.com", "ADMIN")
    state = await start_oauth(client, admin["headers"])
    await client.delete(f"/api/v1/tenants/members/{admin['user_id']}", headers=owner["headers"])
    resp = await callback(client, shop=SHOP, code="abc", state=state)
    assert resp.status_code == 403


async def test_oauth_failures_return_the_user_to_the_frontend(client: AsyncClient, shopify_app):
    owner = await register(client, "OauthFail")
    state = await start_oauth(client, owner["headers"])
    declined = await callback(client, shop=SHOP, state=state, error="access_denied")
    assert redirect_query(declined)["shopify_status"] == "error"

    with patch(
        "app.api.routes.stores.exchange_code_for_token", side_effect=ShopifyOAuthError("nope")
    ):
        failed = await callback(client, shop=SHOP, code="abc", state=state)
    assert redirect_query(failed)["shopify_status"] == "error"
    assert (await client.get("/api/v1/stores", headers=owner["headers"])).json() == []


async def test_connect_reports_missing_shopify_credentials(client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "SHOPIFY_CLIENT_ID", "")
    owner = await register(client, "NoApp")
    resp = await client.post(
        "/api/v1/stores/shopify/connect", headers=owner["headers"], json={"shop": SHOP}
    )
    assert resp.status_code == 503


def test_oauth_state_expires():
    from jose import jwt

    expired = jwt.encode(
        {
            "purpose": "shopify_oauth",
            "tenant_id": "t",
            "shop": SHOP,
            "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    assert validate_oauth_state(expired) is None
    assert validate_oauth_state(generate_oauth_state("t", SHOP)) is not None


# --- Synchronization -----------------------------------------------------------------


async def connect_demo(client: AsyncClient, owner: dict) -> str:
    resp = await client.post("/api/v1/stores/demo/connect", headers=owner["headers"])
    assert resp.status_code == 201
    return resp.json()["id"]


async def test_one_failing_resource_yields_partial_and_keeps_the_rest(client: AsyncClient):
    owner = await register(client, "Partial")
    store_id = await connect_demo(client, owner)
    with patch(f"{CLIENT}.fetch_all_customers", side_effect=RuntimeError("Access denied")):
        await client.post(f"/api/v1/sync/stores/{store_id}", headers=owner["headers"])

    run = (
        await client.get(f"/api/v1/sync/stores/{store_id}/status", headers=owner["headers"])
    ).json()
    assert (run["resource_type"], run["status"], run["items_synced"]) == ("ALL", "PARTIAL", 6)
    assert run["error_message"] == "Customers: Access denied"

    history = (await client.get("/api/v1/sync/history", headers=owner["headers"])).json()["items"]
    by_type = {h["resource_type"]: h["status"] for h in history}
    assert by_type == {
        "ALL": "PARTIAL",
        "PRODUCTS": "SUCCESS",
        "ORDERS": "SUCCESS",
        "CUSTOMERS": "FAILED",
    }
    store = (await client.get(f"/api/v1/stores/{store_id}", headers=owner["headers"])).json()
    assert (store["products_count"], store["orders_count"], store["customers_count"]) == (3, 3, 0)
    assert store["last_synced_at"] is not None


async def test_failure_while_writing_rolls_back_the_whole_resource(client: AsyncClient):
    owner = await register(client, "Atomic")
    store_id = await connect_demo(client, owner)
    rows = [
        {"shopify_product_id": "gid://shopify/Product/1", "title": "ok"},
        {"title": "has no Shopify id"},
    ]
    with patch(f"{CLIENT}.fetch_all_products", return_value=rows):
        await client.post(
            f"/api/v1/sync/stores/{store_id}",
            headers=owner["headers"],
            json={"resource_type": "PRODUCTS"},
        )
    async with session_factory() as session:
        await set_tenant_rls_context(session, owner["tenant"]["id"])
        assert (await session.execute(select(Product))).scalars().all() == []
        log = (await session.execute(select(SyncLog))).scalars().one()
        assert log.status == SyncStatus.FAILED


async def test_second_sync_is_rejected_while_one_is_running(client: AsyncClient):
    owner = await register(client, "Busy")
    store_id = await connect_demo(client, owner)
    url = f"/api/v1/sync/stores/{store_id}"
    with patch("app.services.sync_service._run_sync_task"):  # leaves the run IN_PROGRESS
        assert (await client.post(url, headers=owner["headers"])).status_code == 202
    assert (await client.post(url, headers=owner["headers"])).status_code == 409

    # A run orphaned by a restart stops blocking once it is stale
    async with session_factory() as session:
        await set_tenant_rls_context(session, owner["tenant"]["id"])
        await session.execute(
            update(SyncLog).values(started_at=datetime.now(timezone.utc) - timedelta(hours=1))
        )
        await session.commit()
    assert (await client.post(url, headers=owner["headers"])).status_code == 202
    history = (await client.get("/api/v1/sync/history", headers=owner["headers"])).json()["items"]
    assert sorted(h["status"] for h in history if h["resource_type"] == "ALL") == [
        "FAILED",
        "SUCCESS",
    ]


# --- Metrics, ordering and filters -------------------------------------------------------


async def seed_orders(tenant_id: str, store_id: str, rows: list) -> None:
    async with session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        for i, (placed, price, currency, status) in enumerate(rows):
            session.add(
                Order(
                    tenant_id=tenant_id,
                    store_id=store_id,
                    shopify_order_id=f"gid://shopify/Order/{i}",
                    order_number=f"#{i}",
                    total_price=price,
                    currency=currency,
                    financial_status=status,
                    raw_data={"createdAt": placed.strftime("%Y-%m-%dT%H:%M:%SZ")},
                )
            )
        await session.commit()


async def test_metrics_use_order_date_and_never_mix_currencies(client: AsyncClient):
    owner = await register(client, "Metrics")
    store_id = await connect_demo(client, owner)
    now = datetime.now(timezone.utc)
    await seed_orders(
        owner["tenant"]["id"],
        store_id,
        [(now, 10, "INR", "PAID")] * 12  # more than any "recent orders" page
        + [(now - timedelta(days=3), 5, "INR", "PAID"), (now - timedelta(days=40), 7, "INR", "PAID")]
        + [(now, 1000, "EUR", "PAID")],
    )

    summary = (await client.get("/api/v1/dashboard/summary", headers=owner["headers"])).json()
    assert (summary["currency"], float(summary["total_revenue"])) == ("INR", 132.0)
    assert {r["currency"]: float(r["revenue"]) for r in summary["revenue_by_currency"]} == {
        "INR": 132.0,
        "EUR": 1000.0,
    }

    trend = (
        await client.get("/api/v1/dashboard/sales-trend?days=7", headers=owner["headers"])
    ).json()
    assert trend["currency"] == "INR"
    assert len(trend["points"]) == 7
    by_day = {p["date"]: (p["orders"], float(p["sales"])) for p in trend["points"] if p["orders"]}
    assert by_day == {
        now.date().isoformat(): (12, 120.0),
        (now - timedelta(days=3)).date().isoformat(): (1, 5.0),
    }


async def test_orders_are_listed_by_date_placed(client: AsyncClient):
    owner = await register(client, "Ordering")
    store_id = await connect_demo(client, owner)
    now = datetime.now(timezone.utc)
    ages = [5, 1, 9, 3]
    await seed_orders(
        owner["tenant"]["id"],
        store_id,
        [(now - timedelta(days=d), 1, "USD", "PAID") for d in ages],
    )
    items = (await client.get("/api/v1/orders", headers=owner["headers"])).json()["items"]
    placed = [i["placed_at"] for i in items]
    assert placed == sorted(placed, reverse=True)
    assert len(placed) == 4


async def test_pagination_is_stable_when_rows_share_a_timestamp(client: AsyncClient):
    owner = await register(client, "Paging")
    store_id = await connect_demo(client, owner)
    rows = [
        {"shopify_product_id": f"gid://shopify/Product/{i}", "title": f"P{i}"} for i in range(23)
    ]
    with patch(f"{CLIENT}.fetch_all_products", return_value=rows):
        await client.post(
            f"/api/v1/sync/stores/{store_id}",
            headers=owner["headers"],
            json={"resource_type": "PRODUCTS"},
        )
    seen = []
    for page in range(1, 6):
        resp = await client.get(
            f"/api/v1/products?page={page}&page_size=5", headers=owner["headers"]
        )
        seen += [p["id"] for p in resp.json()["items"]]
    assert len(seen) == len(set(seen)) == 23


async def test_filters_treat_wildcards_literally(client: AsyncClient):
    owner = await register(client, "Wildcards")
    store_id = await connect_demo(client, owner)
    await client.post(f"/api/v1/sync/stores/{store_id}", headers=owner["headers"])
    for query in ("products?search=%25", "orders?search=%25", "orders?status=%25", "customers?search=_"):
        resp = await client.get(f"/api/v1/{query}", headers=owner["headers"])
        assert resp.json()["total"] == 0, query


async def test_customer_amount_reports_its_currency(client: AsyncClient):
    owner = await register(client, "Currency")
    store_id = await connect_demo(client, owner)
    await client.post(f"/api/v1/sync/stores/{store_id}", headers=owner["headers"])
    items = (await client.get("/api/v1/customers", headers=owner["headers"])).json()["items"]
    assert {i["currency"] for i in items} == {"USD"}


# --- Connected and disconnected stores -------------------------------------------------------


async def tenant_with_two_stores(client: AsyncClient, name: str) -> dict:
    """Store A (demo, synced) stays connected; store B has history and is disconnected."""
    owner = await register(client, name)
    tenant_id = owner["tenant"]["id"]
    owner["store_a"] = await connect_demo(client, owner)
    await client.post(f"/api/v1/sync/stores/{owner['store_a']}", headers=owner["headers"])

    now = datetime.now(timezone.utc)
    async with session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        store_b = ShopifyStore(
            tenant_id=tenant_id,
            shop_domain=SHOP,
            access_token_encrypted="ciphertext",
            scope="read_products",
            is_active=True,
        )
        session.add(store_b)
        await session.flush()
        owned = {"tenant_id": tenant_id, "store_id": store_b.id}
        session.add_all([
            Product(**owned, shopify_product_id="b-p1", title="Old lamp", product_type="Archive"),
            Order(
                **owned,
                shopify_order_id="b-o1",
                order_number="#B1",
                total_price=5000,
                currency="EUR",
                financial_status="PAID",
                raw_data={"createdAt": now.strftime("%Y-%m-%dT%H:%M:%SZ")},
            ),
            Customer(**owned, shopify_customer_id="b-c1", email="old@example.com"),
            SyncLog(
                **owned,
                resource_type=SyncResourceType.ALL,
                status=SyncStatus.SUCCESS,
                items_synced=3,
                started_at=now + timedelta(minutes=1),
                completed_at=now + timedelta(minutes=2),
            ),
        ])
        owner["store_b"] = store_b.id
        await session.commit()
    return owner


async def disconnect(client: AsyncClient, owner: dict, store_id: str) -> None:
    resp = await client.delete(f"/api/v1/stores/{store_id}", headers=owner["headers"])
    assert resp.status_code == 200


async def get(client: AsyncClient, owner: dict, path: str) -> dict:
    resp = await client.get(f"/api/v1{path}", headers=owner["headers"])
    assert resp.status_code == 200, path
    return resp.json()


async def test_dashboard_excludes_disconnected_stores(client: AsyncClient):
    owner = await tenant_with_two_stores(client, "TwoStores")
    before = await get(client, owner, "/dashboard/summary")
    assert (before["total_stores"], before["total_products"]) == (2, 4)
    assert (before["total_orders"], before["total_customers"]) == (4, 3)

    await disconnect(client, owner, owner["store_b"])
    after = await get(client, owner, "/dashboard/summary")
    assert (after["total_stores"], after["total_products"]) == (1, 3)
    assert (after["total_orders"], after["total_customers"]) == (3, 2)
    assert [r["currency"] for r in after["revenue_by_currency"]] == ["USD"]
    assert "Archive" not in [t["product_type"] for t in after["products_by_type"]]
    # Both stores stay listed, with their status
    assert {s["id"]: s["is_active"] for s in after["stores"]} == {
        owner["store_a"]: True,
        owner["store_b"]: False,
    }
    # Store B's newer run no longer counts as the last synchronization
    assert after["last_sync_time"] < before["last_sync_time"]

    recent = await get(client, owner, "/dashboard/recent-orders")
    assert "#B1" not in [o["order_number"] for o in recent]
    trend = await get(client, owner, "/dashboard/sales-trend?days=7")
    assert (trend["currency"], sum(p["orders"] for p in trend["points"])) == ("USD", 3)

    await disconnect(client, owner, owner["store_a"])
    empty = await get(client, owner, "/dashboard/summary")
    assert (empty["total_stores"], empty["total_products"], empty["total_orders"]) == (0, 0, 0)
    assert (float(empty["total_revenue"]), empty["last_sync_time"]) == (0.0, None)
    trend = await get(client, owner, "/dashboard/sales-trend?days=7")
    assert sum(p["orders"] for p in trend["points"]) == 0


async def test_lists_hide_disconnected_stores_unless_selected(client: AsyncClient):
    owner = await tenant_with_two_stores(client, "ListStores")
    await disconnect(client, owner, owner["store_b"])
    for path, connected_total in (("/products", 3), ("/orders", 3), ("/customers", 2)):
        default = await get(client, owner, path)
        assert default["total"] == connected_total, path
        assert {i["store_id"] for i in default["items"]} == {owner["store_a"]}, path

        historical = await get(client, owner, f"{path}?store_id={owner['store_b']}")
        assert historical["total"] == 1, path
        record = historical["items"][0]
        assert record["store_id"] == owner["store_b"]
        # A record that is addressed directly stays readable
        assert (await get(client, owner, f"{path}/{record['id']}"))["id"] == record["id"]

        # Combined with other filters
        miss = await get(client, owner, f"{path}?store_id={owner['store_b']}&search=no-such-record")
        assert miss["total"] == 0, path
    # Searching does not bring hidden records back
    assert (await get(client, owner, "/products?search=lamp"))["total"] == 0


async def test_historical_filter_respects_tenant_isolation(client: AsyncClient):
    owner = await tenant_with_two_stores(client, "IsolatedA")
    other = await register(client, "IsolatedB")
    await disconnect(client, owner, owner["store_b"])
    for path in ("/products", "/orders", "/customers", "/sync/history"):
        for store_id in (owner["store_a"], owner["store_b"]):
            assert (await get(client, other, f"{path}?store_id={store_id}"))["total"] == 0


async def test_disconnected_store_cannot_sync_and_keeps_its_history(client: AsyncClient):
    owner = await tenant_with_two_stores(client, "NoSync")
    await disconnect(client, owner, owner["store_b"])
    for resource in ("ALL", "PRODUCTS", "ORDERS", "CUSTOMERS"):
        resp = await client.post(
            f"/api/v1/sync/stores/{owner['store_b']}",
            headers=owner["headers"],
            json={"resource_type": resource},
        )
        assert resp.status_code == 400
    history = await get(client, owner, f"/sync/history?store_id={owner['store_b']}")
    assert [h["items_synced"] for h in history["items"]] == [3]
    assert (await get(client, owner, "/sync/history"))["total"] == 5
    # The connected store is unaffected
    resp = await client.post(f"/api/v1/sync/stores/{owner['store_a']}", headers=owner["headers"])
    assert resp.status_code == 202


async def test_disconnecting_during_a_sync_stops_it_from_writing(client: AsyncClient):
    owner = await register(client, "MidSync")
    store_id = await connect_demo(client, owner)

    async def disconnect_then_return_products(self):
        await disconnect(client, owner, store_id)
        return [{"shopify_product_id": "late", "title": "Too late"}]

    with patch(f"{CLIENT}.fetch_all_products", disconnect_then_return_products):
        await client.post(
            f"/api/v1/sync/stores/{store_id}",
            headers=owner["headers"],
            json={"resource_type": "PRODUCTS"},
        )
    run = await get(client, owner, f"/sync/stores/{store_id}/status")
    assert run["status"] == "FAILED"
    assert "disconnected" in run["error_message"]
    assert (await get(client, owner, f"/products?store_id={store_id}"))["total"] == 0


async def test_reconnecting_reuses_the_store_and_restores_its_records(
    client: AsyncClient, shopify_app
):
    owner = await tenant_with_two_stores(client, "Reconnect")
    await disconnect(client, owner, owner["store_b"])
    state = await start_oauth(client, owner["headers"])
    with patch(
        "app.api.routes.stores.exchange_code_for_token",
        return_value={"access_token": "shpat_synthetic", "scope": "read_products"},
    ):
        resp = await callback(client, shop=SHOP, code="abc", state=state)
    assert redirect_query(resp) == {"shopify_status": "connected", "shop": SHOP}

    stores = (await client.get("/api/v1/stores", headers=owner["headers"])).json()
    assert len(stores) == 2
    store_b = next(s for s in stores if s["shop_domain"] == SHOP)
    assert (store_b["id"], store_b["is_active"]) == (owner["store_b"], True)
    assert store_b["orders_count"] == 1
    summary = await get(client, owner, "/dashboard/summary")
    assert (summary["total_stores"], summary["total_orders"]) == (2, 4)

    # Synchronizing the same records again updates them instead of duplicating them
    rows = [{"shopify_product_id": "b-p1", "title": "Renamed lamp"}]
    with patch(f"{CLIENT}.fetch_all_products", return_value=rows):
        resp = await client.post(
            f"/api/v1/sync/stores/{owner['store_b']}",
            headers=owner["headers"],
            json={"resource_type": "PRODUCTS"},
        )
    assert resp.status_code == 202
    products = await get(client, owner, f"/products?store_id={owner['store_b']}")
    assert [p["title"] for p in products["items"]] == ["Renamed lamp"]


# --- Configuration -------------------------------------------------------------------------


@pytest.mark.parametrize("missing", ["SECRET_KEY", "SHOPIFY_ENCRYPTION_KEY"])
@pytest.mark.parametrize("value", ["", "replace-with-a-real-value"])
def test_production_refuses_to_start_without_secrets(monkeypatch, missing, value):
    values = {"SECRET_KEY": "s" * 43, "SHOPIFY_ENCRYPTION_KEY": "k" * 43, missing: value}
    with pytest.raises(ValueError, match=missing):
        Settings(_env_file=None, ENVIRONMENT="production", **values)


def test_development_uses_a_random_key_instead_of_a_shared_default(monkeypatch):
    monkeypatch.delenv("SECRET_KEY", raising=False)
    monkeypatch.delenv("SHOPIFY_ENCRYPTION_KEY", raising=False)
    first, second = Settings(_env_file=None), Settings(_env_file=None)
    assert first.SECRET_KEY != second.SECRET_KEY
    assert first.SHOPIFY_ENCRYPTION_KEY != second.SHOPIFY_ENCRYPTION_KEY
