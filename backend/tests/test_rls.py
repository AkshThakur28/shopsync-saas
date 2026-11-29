"""
Row-Level Security tests.

These query the database directly, without any WHERE tenant_id clause, to prove that
PostgreSQL itself isolates tenants even if application code forgets to filter.
"""
import pytest
from httpx import AsyncClient
from sqlalchemy import select, text, update
from sqlalchemy.exc import DBAPIError
from app.db.session import set_tenant_rls_context
from app.models import Customer, Order, Product, ShopifyStore, SyncLog, TenantInvitation
from tests.conftest import is_postgres, test_async_session_factory as session_factory, test_engine

pytestmark = pytest.mark.skipif(not is_postgres, reason="RLS requires PostgreSQL")

TENANT_TABLES = [
    "shopify_stores",
    "products",
    "orders",
    "customers",
    "sync_logs",
    "tenant_invitations",
]


async def _tenant_with_data(client: AsyncClient, name: str) -> tuple[str, dict]:
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": name,
            "full_name": "RLS Owner",
            "email": f"owner@{name.lower()}.com",
            "password": "Password123!",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    store = await client.post("/api/v1/stores/demo/connect", headers=headers)
    assert store.status_code == 201
    sync = await client.post(f"/api/v1/sync/stores/{store.json()['id']}", headers=headers)
    assert sync.status_code == 202
    return reg.json()["tenant"]["id"], headers


async def test_requests_run_as_restricted_role():
    async with test_engine.connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles "
                    "WHERE rolname = current_user"
                )
            )
        ).one()
    assert tuple(row) == ("shopsync_app", False, False)


async def test_migrations_force_rls_on_every_tenant_table():
    async with test_engine.connect() as conn:
        rows = (
            await conn.execute(
                text(
                    "SELECT relname, relrowsecurity AND relforcerowsecurity FROM pg_class "
                    "WHERE relnamespace = 'public'::regnamespace AND relname = ANY(:tables)"
                ),
                {"tables": TENANT_TABLES},
            )
        ).all()
    assert dict(rows) == {table: True for table in TENANT_TABLES}


async def test_every_model_with_tenant_id_is_covered_by_rls():
    """A new tenant-owned table must not be added without a policy."""
    from app.db.base import Base

    owned = {t.name for t in Base.metadata.sorted_tables if "tenant_id" in t.columns}
    # Memberships are read at login, before any tenant is known.
    assert owned - {"tenant_memberships"} == set(TENANT_TABLES)


async def test_unscoped_queries_see_only_the_bound_tenant(client: AsyncClient):
    tenant_a, _ = await _tenant_with_data(client, "RlsAlpha")
    tenant_b, _ = await _tenant_with_data(client, "RlsBeta")

    for model in (ShopifyStore, Product, Order, Customer, SyncLog):
        for tenant_id in (tenant_a, tenant_b):
            async with session_factory() as session:
                await set_tenant_rls_context(session, tenant_id)
                owners = set((await session.execute(select(model.tenant_id))).scalars())
            assert owners == {tenant_id}, model.__tablename__

        async with session_factory() as session:
            assert (await session.execute(select(model))).scalars().all() == []


async def test_writes_to_another_tenant_are_rejected(client: AsyncClient):
    tenant_a, _ = await _tenant_with_data(client, "RlsGamma")
    tenant_b, _ = await _tenant_with_data(client, "RlsDelta")

    async with session_factory() as session:
        await set_tenant_rls_context(session, tenant_b)
        result = await session.execute(
            update(Product)
            .where(Product.tenant_id == tenant_a)
            .values(title="hijacked")
            .execution_options(synchronize_session=False)
        )
        assert result.rowcount == 0

        session.add(
            ShopifyStore(
                tenant_id=tenant_a,
                shop_domain="intruder.myshopify.com",
                access_token_encrypted="x",
                scope="",
            )
        )
        with pytest.raises(DBAPIError, match="row-level security"):
            await session.flush()


async def test_context_survives_commit_and_rollback(client: AsyncClient):
    tenant_id, _ = await _tenant_with_data(client, "RlsEpsilon")
    async with session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        assert (await session.execute(select(Product))).scalars().all()
        await session.commit()
        assert (await session.execute(select(Product))).scalars().all()
        await session.rollback()
        assert (await session.execute(select(Product))).scalars().all()


async def test_session_cannot_be_rebound_to_another_tenant(client: AsyncClient):
    async with session_factory() as session:
        await set_tenant_rls_context(session, "tenant-one")
        with pytest.raises(RuntimeError):
            await set_tenant_rls_context(session, "tenant-two")


async def test_invitation_is_visible_only_with_its_token_hash(client: AsyncClient):
    from unittest.mock import patch
    from app.db.session import set_invitation_rls_context

    _, headers = await _tenant_with_data(client, "RlsZeta")
    with patch("app.services.tenant_service.send_invitation_email"):
        for email in ("one@zeta.local", "two@zeta.local"):
            resp = await client.post(
                "/api/v1/tenants/invitations/send",
                headers=headers,
                json={"email": email, "role": "MEMBER"},
            )
            assert resp.status_code == 201
    tenant_id = resp.json()["tenant_id"]

    async with session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        hashes = (await session.execute(select(TenantInvitation.token_hash))).scalars().all()
    assert len(hashes) == 2

    async with session_factory() as session:
        assert (await session.execute(select(TenantInvitation.id))).all() == []
    async with session_factory() as session:
        await set_invitation_rls_context(session, hashes[0])
        visible = (await session.execute(select(TenantInvitation.token_hash))).scalars().all()
        assert visible == [hashes[0]]
        # The lookup policy is SELECT-only.
        result = await session.execute(
            update(TenantInvitation)
            .values(role="OWNER")
            .execution_options(synchronize_session=False)
        )
        assert result.rowcount == 0
