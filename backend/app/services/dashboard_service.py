from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import List
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.store import ShopifyStore
from app.repositories.store_repo import StoreRepository
from app.repositories.product_repo import ProductRepository
from app.repositories.order_repo import PLACED_AT_TEXT, OrderRepository
from app.repositories.customer_repo import CustomerRepository
from app.repositories.sync_log_repo import SyncLogRepository
from app.schemas.dashboard import (
    CurrencyRevenue,
    DashboardSummaryResponse,
    ProductTypeCount,
    StoreSummary,
    RecentOrderSummary,
    SalesTrendPoint,
    SalesTrendResponse,
    SyncActivitySummary,
)

DEFAULT_CURRENCY = "USD"


class DashboardService:
    def __init__(self, session: AsyncSession, tenant_id: str):
        self.session = session
        self.tenant_id = tenant_id
        self.store_repo = StoreRepository(session, tenant_id)
        self.product_repo = ProductRepository(session, tenant_id)
        self.order_repo = OrderRepository(session, tenant_id)
        self.customer_repo = CustomerRepository(session, tenant_id)
        self.sync_log_repo = SyncLogRepository(session, tenant_id)

    async def get_summary(self) -> DashboardSummaryResponse:
        stores = await self.store_repo.list()
        latest_logs = await self.sync_log_repo.get_latest_by_store()
        last_completed = await self.sync_log_repo.get_last_completed_by_store()

        store_summaries = [
            StoreSummary(
                id=s.id,
                shop_domain=s.shop_domain,
                is_active=s.is_active,
                is_demo=s.is_demo,
                last_sync=last_completed.get(s.id),
                sync_status=latest_logs[s.id].status if s.id in latest_logs else None,
            )
            for s in stores
        ]

        revenue = await self.order_repo.get_revenue_by_currency()
        currency, _, total_revenue = revenue[0] if revenue else (DEFAULT_CURRENCY, 0, Decimal("0"))

        return DashboardSummaryResponse(
            total_stores=await self.store_repo.count([ShopifyStore.is_active.is_(True)]),
            total_products=await self.product_repo.count([self.product_repo.store_filter()]),
            total_orders=await self.order_repo.count([self.order_repo.store_filter()]),
            total_customers=await self.customer_repo.count([self.customer_repo.store_filter()]),
            total_revenue=total_revenue,
            currency=currency,
            revenue_by_currency=[
                CurrencyRevenue(currency=c, orders=n, revenue=amount) for c, n, amount in revenue
            ],
            products_by_type=[
                ProductTypeCount(product_type=t, count=n)
                for t, n in await self.product_repo.count_by_type()
            ],
            stores=store_summaries,
            last_sync_time=max(
                (last_completed[s.id] for s in stores if s.is_active and s.id in last_completed),
                default=None,
            ),
        )

    async def get_sales_trend(self, days: int) -> SalesTrendResponse:
        revenue = await self.order_repo.get_revenue_by_currency()
        currency = revenue[0][0] if revenue else DEFAULT_CURRENCY
        today = datetime.now(timezone.utc).date()
        dates = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
        totals = await self.order_repo.get_daily_totals(since=dates[0], currency=currency)
        return SalesTrendResponse(
            currency=currency,
            points=[
                SalesTrendPoint(
                    date=day,
                    orders=totals.get(day, (0, Decimal("0")))[0],
                    sales=totals.get(day, (0, Decimal("0")))[1],
                )
                for day in dates
            ],
        )

    async def get_recent_orders(self, limit: int = 10) -> List[RecentOrderSummary]:
        orders = await self.order_repo.list(
            skip=0,
            limit=limit,
            order_by=PLACED_AT_TEXT.desc(),
            filters=[self.order_repo.store_filter()],
        )
        return [
            RecentOrderSummary(
                id=o.id,
                shopify_order_id=o.shopify_order_id,
                order_number=o.order_number,
                customer_email=o.email,
                total_price=Decimal(str(o.total_price)),
                currency=o.currency,
                financial_status=o.financial_status,
                fulfillment_status=o.fulfillment_status,
                store_id=o.store_id,
                placed_at=o.placed_at,
                created_at=o.created_at,
            )
            for o in orders
        ]

    async def get_sync_activity(self, limit: int = 10) -> List[SyncActivitySummary]:
        logs = await self.sync_log_repo.list_recent_activity(limit=limit)
        return [
            SyncActivitySummary(
                id=log.id,
                store_id=log.store_id,
                shop_domain=log.store.shop_domain if log.store else "Unknown",
                resource_type=log.resource_type,
                status=log.status,
                items_synced=log.items_synced,
                error_message=log.error_message,
                started_at=log.started_at,
                completed_at=log.completed_at,
            )
            for log in logs
        ]
