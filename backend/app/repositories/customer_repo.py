from decimal import Decimal
from typing import Any, Dict, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.customer import Customer
from app.repositories.base import TenantScopedRepository
from app.integrations.shopify.normalization import safe_int, safe_decimal, safe_str


class CustomerRepository(TenantScopedRepository[Customer]):
    def __init__(self, session: AsyncSession, tenant_id: str):
        super().__init__(Customer, session, tenant_id)

    async def get_by_shopify_id(self, shopify_customer_id: str) -> Optional[Customer]:
        stmt = select(Customer).where(
            Customer.tenant_id == self.tenant_id,
            Customer.shopify_customer_id == shopify_customer_id,
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def upsert(self, data: Dict[str, Any]) -> Customer:
        clean = dict(data)
        if "orders_count" in clean:
            clean["orders_count"] = safe_int(clean["orders_count"], default=0)
        elif "numberOfOrders" in clean:
            clean["orders_count"] = safe_int(clean.pop("numberOfOrders"), default=0)

        if "total_spent" in clean:
            clean["total_spent"] = safe_decimal(clean["total_spent"], default=Decimal("0.00"))
        elif "amountSpent" in clean:
            clean["total_spent"] = safe_decimal(clean.pop("amountSpent"), default=Decimal("0.00"))

        if "first_name" in clean:
            clean["first_name"] = safe_str(clean["first_name"], max_length=255)
        if "last_name" in clean:
            clean["last_name"] = safe_str(clean["last_name"], max_length=255)
        if "email" in clean:
            clean["email"] = safe_str(clean["email"], max_length=255)
        if "phone" in clean:
            clean["phone"] = safe_str(clean["phone"], max_length=50)

        shopify_id = str(clean["shopify_customer_id"])
        existing = await self.get_by_shopify_id(shopify_id)
        if existing:
            for k, v in clean.items():
                if k not in ("id", "tenant_id", "created_at"):
                    setattr(existing, k, v)
            await self.session.flush()
            return existing
        else:
            return await self.create(**clean)
