from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Type
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import BackgroundTasks, HTTPException, status
from app.core.encryption import decrypt_token
from app.core.logging import logger
from app.models.sync_log import SyncLog, SyncResourceType, SyncStatus
from app.repositories.base import TenantScopedRepository
from app.repositories.store_repo import StoreRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.order_repo import OrderRepository
from app.repositories.customer_repo import CustomerRepository
from app.repositories.sync_log_repo import SyncLogRepository
from app.integrations.shopify.client import ShopifyGraphQLClient
from app.schemas.sync import SyncStatusResponse
from app.db import session as db_session
from app.db.session import set_tenant_rls_context

# BackgroundTasks run inside the API process, so a restart can orphan a run. A run
# older than this no longer blocks new ones and is closed as FAILED.
STALE_RUN_AFTER = timedelta(minutes=30)
MAX_ERROR_LENGTH = 1000


@dataclass
class ResourceResult:
    resource_type: SyncResourceType
    items_synced: int = 0
    error: Optional[str] = None


async def _update_sync_log(
    tenant_id: str,
    sync_log_id: str,
    sync_status: SyncStatus,
    items_synced: int = 0,
    error_message: Optional[str] = None,
    children: Optional[List[ResourceResult]] = None,
) -> None:
    """
    Write a run's final state in its own session, so it is recorded even if the
    session doing the work is broken.
    """
    async with db_session.async_session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        repo = SyncLogRepository(session, tenant_id)
        sync_log = await repo.get_by_id(sync_log_id)
        if not sync_log:
            logger.error(f"SyncLog {sync_log_id} not found while recording {sync_status}.")
            return
        now = datetime.now(timezone.utc)
        sync_log.status = sync_status
        sync_log.items_synced = items_synced
        sync_log.error_message = error_message[:MAX_ERROR_LENGTH] if error_message else None
        sync_log.completed_at = now
        for child in children or []:
            await repo.create(
                store_id=sync_log.store_id,
                resource_type=child.resource_type,
                status=SyncStatus.FAILED if child.error else SyncStatus.SUCCESS,
                items_synced=child.items_synced,
                error_message=child.error[:MAX_ERROR_LENGTH] if child.error else None,
                started_at=sync_log.started_at,
                completed_at=now,
            )
        await session.commit()


async def _load_client(tenant_id: str, store_id: str) -> Optional[ShopifyGraphQLClient]:
    async with db_session.async_session_factory() as session:
        await set_tenant_rls_context(session, tenant_id)
        store = await StoreRepository(session, tenant_id).get_by_id(store_id)
        if not store or not store.is_active:
            return None
        if store.is_demo:
            return ShopifyGraphQLClient(store.shop_domain, "demo-token", is_demo=True)
        return ShopifyGraphQLClient(
            store.shop_domain, decrypt_token(store.access_token_encrypted)
        )


async def _sync_resource(
    tenant_id: str,
    store_id: str,
    resource_type: SyncResourceType,
    fetch: Callable[[], Awaitable[List[Dict[str, Any]]]],
    repository: Type[TenantScopedRepository],
) -> ResourceResult:
    """
    Fetch and store one resource in one transaction. A failure rolls back only this
    resource, so (for example) a missing customer permission does not discard the
    products and orders that did sync.
    """
    result = ResourceResult(resource_type)
    try:
        items = await fetch()  # network first: no database connection is held
        async with db_session.async_session_factory() as session:
            await set_tenant_rls_context(session, tenant_id)
            # Locked, so the store cannot be disconnected between this check and the writes.
            store = await StoreRepository(session, tenant_id).get_for_update(store_id)
            if not store or not store.is_active:
                raise RuntimeError("The store was disconnected during synchronization.")
            repo = repository(session, tenant_id)
            for item in items:
                await repo.upsert({**item, "store_id": store_id})
            await session.commit()
        result.items_synced = len(items)
    except Exception as exc:
        logger.error(f"Sync of {resource_type.value} for store {store_id} failed", exc_info=True)
        result.error = str(exc) or exc.__class__.__name__
    return result


async def _run_sync_task(
    tenant_id: str,
    store_id: str,
    sync_log_id: str,
    resource_type: SyncResourceType,
) -> None:
    """Background task: sync the requested resources and record the outcome."""
    try:
        client = await _load_client(tenant_id, store_id)
        if client is None:
            await _update_sync_log(
                tenant_id,
                sync_log_id,
                SyncStatus.FAILED,
                error_message="Store is inactive or does not exist.",
            )
            return

        plan = [
            (SyncResourceType.PRODUCTS, client.fetch_all_products, ProductRepository),
            (SyncResourceType.ORDERS, client.fetch_all_orders, OrderRepository),
            (SyncResourceType.CUSTOMERS, client.fetch_all_customers, CustomerRepository),
        ]
        results = [
            await _sync_resource(tenant_id, store_id, resource, fetch, repository)
            for resource, fetch, repository in plan
            if resource_type in (resource, SyncResourceType.ALL)
        ]

        failed = [r for r in results if r.error]
        if not failed:
            outcome = SyncStatus.SUCCESS
        elif len(failed) == len(results):
            outcome = SyncStatus.FAILED
        else:
            outcome = SyncStatus.PARTIAL

        is_all = resource_type == SyncResourceType.ALL
        error = "; ".join(
            f"{r.resource_type.value.title()}: {r.error}" if is_all else r.error for r in failed
        )
        await _update_sync_log(
            tenant_id,
            sync_log_id,
            outcome,
            items_synced=sum(r.items_synced for r in results),
            error_message=error or None,
            # An ALL run also records one entry per resource with its own count.
            children=results if is_all else None,
        )
        logger.info(
            f"Sync {sync_log_id} finished as {outcome.value}: "
            + ", ".join(f"{r.resource_type.value}={r.items_synced}" for r in results)
        )
    except Exception as exc:
        logger.error(f"Sync {sync_log_id} failed unexpectedly", exc_info=True)
        try:
            await _update_sync_log(
                tenant_id, sync_log_id, SyncStatus.FAILED, error_message=str(exc)
            )
        except Exception:
            logger.critical(f"Could not record failure of sync {sync_log_id}", exc_info=True)


def to_sync_status_response(log: SyncLog) -> SyncStatusResponse:
    return SyncStatusResponse(
        sync_id=log.id,
        store_id=log.store_id,
        resource_type=log.resource_type,
        status=log.status,
        items_synced=log.items_synced,
        error_message=log.error_message,
        started_at=log.started_at,
        completed_at=log.completed_at,
    )


class SyncService:
    def __init__(self, session: AsyncSession, tenant_id: str):
        self.session = session
        self.tenant_id = tenant_id
        self.store_repo = StoreRepository(session, tenant_id)
        self.sync_log_repo = SyncLogRepository(session, tenant_id)

    async def trigger_sync(
        self,
        store_id: str,
        resource_type: SyncResourceType,
        background_tasks: BackgroundTasks,
    ) -> SyncStatusResponse:
        # Locking the store row serializes concurrent triggers, so only one of them
        # can pass the "already running" check below.
        store = await self.store_repo.get_for_update(store_id)
        if not store:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")
        if not store.is_active:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Store is not active")

        now = datetime.now(timezone.utc)
        await self.sync_log_repo.fail_stale_runs(store.id, now - STALE_RUN_AFTER, now)
        if await self.sync_log_repo.get_running_for_store(store.id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A synchronization is already running for this store",
            )

        sync_log = await self.sync_log_repo.create(
            store_id=store.id,
            resource_type=resource_type,
            status=SyncStatus.IN_PROGRESS,
            items_synced=0,
            started_at=now,
        )
        await self.session.commit()

        background_tasks.add_task(
            _run_sync_task,
            self.tenant_id,
            store.id,
            sync_log.id,
            resource_type,
        )
        return to_sync_status_response(sync_log)

    async def get_sync_status(self, store_id: str) -> SyncStatusResponse:
        store = await self.store_repo.get_by_id(store_id)
        if not store:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")

        latest_log = await self.sync_log_repo.get_latest_for_store(store_id)
        if not latest_log:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No sync records found")
        return to_sync_status_response(latest_log)
