from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.product import Product
from app.repositories.base import TenantScopedRepository
from app.integrations.shopify.normalization import safe_int, safe_str


class ProductRepository(TenantScopedRepository[Product]):
    def __init__(self, session: AsyncSession, tenant_id: str):
        super().__init__(Product, session, tenant_id)

    async def get_by_shopify_id(self, shopify_product_id: str) -> Optional[Product]:
        stmt = select(Product).where(
            Product.tenant_id == self.tenant_id,
            Product.shopify_product_id == shopify_product_id,
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def count_by_type(self, limit: int = 5) -> List[Tuple[Optional[str], int]]:
        """Largest product types of connected stores, with their product counts."""
        stmt = (
            select(Product.product_type, func.count(Product.id))
            .where(Product.tenant_id == self.tenant_id, self.store_filter())
            .group_by(Product.product_type)
            .order_by(func.count(Product.id).desc(), Product.product_type)
            .limit(limit)
        )
        res = await self.session.execute(stmt)
        return [(product_type, count) for product_type, count in res.all()]

    async def upsert(self, data: Dict[str, Any]) -> Product:
        clean = dict(data)
        if "variants_count" in clean:
            clean["variants_count"] = safe_int(clean["variants_count"], default=1)
        elif "totalVariants" in clean:
            clean["variants_count"] = safe_int(clean.pop("totalVariants"), default=1)

        if "title" in clean:
            clean["title"] = safe_str(clean["title"], max_length=500, default="Untitled Product")
        if "handle" in clean:
            clean["handle"] = safe_str(clean["handle"], max_length=500)
        if "vendor" in clean:
            clean["vendor"] = safe_str(clean["vendor"], max_length=255)
        if "product_type" in clean:
            clean["product_type"] = safe_str(clean["product_type"], max_length=255)
        if "status" in clean:
            clean["status"] = safe_str(clean["status"], max_length=50, default="ACTIVE")

        shopify_id = str(clean["shopify_product_id"])
        existing = await self.get_by_shopify_id(shopify_id)
        if existing:
            for k, v in clean.items():
                if k not in ("id", "tenant_id", "created_at"):
                    setattr(existing, k, v)
            await self.session.flush()
            return existing
        else:
            return await self.create(**clean)
