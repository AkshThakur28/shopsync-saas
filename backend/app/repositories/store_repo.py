from typing import Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.store import ShopifyStore
from app.repositories.base import TenantScopedRepository


class StoreRepository(TenantScopedRepository[ShopifyStore]):
    def __init__(self, session: AsyncSession, tenant_id: str):
        super().__init__(ShopifyStore, session, tenant_id)

    async def get_by_domain(self, shop_domain: str) -> Optional[ShopifyStore]:
        stmt = select(ShopifyStore).where(
            ShopifyStore.tenant_id == self.tenant_id,
            ShopifyStore.shop_domain == shop_domain.lower().strip(),
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_for_update(self, store_id: str) -> Optional[ShopifyStore]:
        """Load a store with a row lock held until the transaction ends."""
        stmt = (
            select(ShopifyStore)
            .where(
                ShopifyStore.id == store_id,
                ShopifyStore.tenant_id == self.tenant_id,
            )
            .with_for_update()
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()
