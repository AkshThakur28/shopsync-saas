from typing import List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_tenant_id
from app.services.dashboard_service import DashboardService
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    RecentOrderSummary,
    SalesTrendResponse,
    SyncActivitySummary,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    summary="Dashboard Summary KPIs",
    description="Aggregated SaaS metrics: total stores, products, orders, customers, total revenue and last sync.",
)
async def get_dashboard_summary(
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> DashboardSummaryResponse:
    service = DashboardService(session, tenant_id)
    return await service.get_summary()


@router.get(
    "/sales-trend",
    response_model=SalesTrendResponse,
    summary="Daily Sales Trend",
    description="Orders and gross sales per UTC day, in the tenant's primary currency.",
)
async def get_sales_trend(
    days: int = Query(14, ge=1, le=90),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> SalesTrendResponse:
    service = DashboardService(session, tenant_id)
    return await service.get_sales_trend(days=days)


@router.get(
    "/recent-orders",
    response_model=List[RecentOrderSummary],
    summary="Recent Orders",
    description="Fetch recent orders for dashboard feed.",
)
async def get_recent_orders(
    limit: int = Query(10, ge=1, le=50),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> List[RecentOrderSummary]:
    service = DashboardService(session, tenant_id)
    return await service.get_recent_orders(limit=limit)


@router.get(
    "/sync-activity",
    response_model=List[SyncActivitySummary],
    summary="Recent Sync Activity",
    description="Fetch recent synchronization audit events for dashboard feed.",
)
async def get_sync_activity(
    limit: int = Query(10, ge=1, le=50),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> List[SyncActivitySummary]:
    service = DashboardService(session, tenant_id)
    return await service.get_sync_activity(limit=limit)
