from datetime import datetime, timezone
from typing import Dict, List
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status
from app.core.config import settings
from app.models.product import Product
from app.models.order import Order
from app.models.customer import Customer
from app.repositories.store_repo import StoreRepository
from app.repositories.sync_log_repo import SyncLogRepository
from app.schemas.store import StoreResponse


class StoreService:
    def __init__(self, session: AsyncSession, tenant_id: str):
        self.session = session
        self.tenant_id = tenant_id
        self.store_repo = StoreRepository(session, tenant_id)

    async def list_stores(self) -> List[StoreResponse]:
        stores = await self.store_repo.list()
        if not stores:
            return []

        store_ids = [s.id for s in stores]

        # Batch query products count grouped by store_id strictly scoped to tenant_id
        stmt_prod = (
            select(Product.store_id, func.count(Product.id))
            .where(
                Product.tenant_id == self.tenant_id,
                Product.store_id.in_(store_ids),
            )
            .group_by(Product.store_id)
        )
        prod_res = await self.session.execute(stmt_prod)
        prod_counts: Dict[str, int] = dict(prod_res.all())

        # Batch query orders count grouped by store_id strictly scoped to tenant_id
        stmt_order = (
            select(Order.store_id, func.count(Order.id))
            .where(
                Order.tenant_id == self.tenant_id,
                Order.store_id.in_(store_ids),
            )
            .group_by(Order.store_id)
        )
        order_res = await self.session.execute(stmt_order)
        order_counts: Dict[str, int] = dict(order_res.all())

        # Batch query customers count grouped by store_id strictly scoped to tenant_id
        stmt_cust = (
            select(Customer.store_id, func.count(Customer.id))
            .where(
                Customer.tenant_id == self.tenant_id,
                Customer.store_id.in_(store_ids),
            )
            .group_by(Customer.store_id)
        )
        cust_res = await self.session.execute(stmt_cust)
        cust_counts: Dict[str, int] = dict(cust_res.all())

        last_synced = await SyncLogRepository(
            self.session, self.tenant_id
        ).get_last_completed_by_store()

        return [
            StoreResponse(
                id=s.id,
                tenant_id=s.tenant_id,
                shop_domain=s.shop_domain,
                scope=s.scope,
                is_active=s.is_active,
                is_demo=s.is_demo,
                installed_at=s.installed_at,
                created_at=s.created_at,
                products_count=prod_counts.get(s.id, 0),
                orders_count=order_counts.get(s.id, 0),
                customers_count=cust_counts.get(s.id, 0),
                last_synced_at=last_synced.get(s.id),
                api_version=settings.SHOPIFY_API_VERSION,
            )
            for s in stores
        ]

    async def get_store(self, store_id: str) -> StoreResponse:
        store = await self.store_repo.get_by_id(store_id)
        if not store:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")

        prod_count = (
            await self.session.execute(
                select(func.count(Product.id)).where(
                    Product.tenant_id == self.tenant_id,
                    Product.store_id == store.id,
                )
            )
        ).scalar() or 0

        order_count = (
            await self.session.execute(
                select(func.count(Order.id)).where(
                    Order.tenant_id == self.tenant_id,
                    Order.store_id == store.id,
                )
            )
        ).scalar() or 0

        cust_count = (
            await self.session.execute(
                select(func.count(Customer.id)).where(
                    Customer.tenant_id == self.tenant_id,
                    Customer.store_id == store.id,
                )
            )
        ).scalar() or 0

        last_synced = await SyncLogRepository(
            self.session, self.tenant_id
        ).get_last_completed_by_store()

        return StoreResponse(
            id=store.id,
            tenant_id=store.tenant_id,
            shop_domain=store.shop_domain,
            scope=store.scope,
            is_active=store.is_active,
            is_demo=store.is_demo,
            installed_at=store.installed_at,
            created_at=store.created_at,
            products_count=prod_count,
            orders_count=order_count,
            customers_count=cust_count,
            last_synced_at=last_synced.get(store.id),
            api_version=settings.SHOPIFY_API_VERSION,
        )

    async def disconnect_store(self, store_id: str) -> None:
        store = await self.store_repo.get_by_id(store_id)
        if not store:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")
        store.is_active = False
        store.access_token_encrypted = ""  # Wipe credentials
        store.uninstalled_at = datetime.now(timezone.utc)
        await self.session.commit()
