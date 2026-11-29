import math
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_tenant_id, require_role
from app.models.membership import TenantMembership, TenantRole
from app.models.sync_log import SyncLog
from app.repositories.sync_log_repo import SyncLogRepository
from app.services.sync_service import SyncService, to_sync_status_response
from app.schemas.common import PaginatedResponse
from app.schemas.sync import SyncTriggerRequest, SyncStatusResponse, ClearHistoryResponse

router = APIRouter(prefix="/sync", tags=["Synchronization"])


@router.post(
    "/stores/{store_id}",
    response_model=SyncStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Trigger Manual Sync",
    description="Enqueue a background synchronization job for the specified Shopify store (Requires OWNER or ADMIN).",
)
async def trigger_store_sync(
    store_id: str,
    background_tasks: BackgroundTasks,
    req: SyncTriggerRequest = SyncTriggerRequest(),
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> SyncStatusResponse:
    service = SyncService(session, tenant_id)
    return await service.trigger_sync(store_id, req.resource_type, background_tasks)


@router.get(
    "/stores/{store_id}/status",
    response_model=SyncStatusResponse,
    summary="Get Store Sync Status",
    description="Fetch current execution status of the latest sync job for a store.",
)
async def get_store_sync_status(
    store_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> SyncStatusResponse:
    service = SyncService(session, tenant_id)
    return await service.get_sync_status(store_id)


@router.get(
    "/history",
    response_model=PaginatedResponse[SyncStatusResponse],
    summary="Sync History",
    description="Paginated audit logs of all synchronization runs.",
)
async def list_sync_history(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    store_id: Optional[str] = Query(None, description="Filter by store ID"),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> PaginatedResponse[SyncStatusResponse]:
    repo = SyncLogRepository(session, tenant_id)
    filters = []
    if store_id:
        filters.append(SyncLog.store_id == store_id.strip())
    skip = (page - 1) * page_size
    items = await repo.list(skip=skip, limit=page_size, filters=filters)
    total = await repo.count(filters=filters)
    total_pages = math.ceil(total / page_size) if total > 0 else 1

    return PaginatedResponse(
        items=[
            to_sync_status_response(log)
            for log in items
        ],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.delete(
    "/history",
    response_model=ClearHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Clear Sync History",
    description="Delete all synchronization history records strictly for the current tenant (Requires OWNER or ADMIN).",
)
async def clear_sync_history(
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> ClearHistoryResponse:
    repo = SyncLogRepository(session, tenant_id)
    deleted_count = await repo.clear_history()
    await session.commit()
    return ClearHistoryResponse(
        message="Synchronization history cleared successfully",
        deleted_count=deleted_count,
    )
