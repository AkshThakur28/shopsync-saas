from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import String, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.order import Order
from app.repositories.base import TenantScopedRepository
from app.integrations.shopify.normalization import safe_decimal, safe_str


# When the customer placed the order, as reported by Shopify (ISO-8601 UTC, so it
# sorts and compares as text). created_at is only when the row was first synced.
PLACED_AT_TEXT = func.coalesce(
    Order.raw_data["createdAt"].as_string(), cast(Order.created_at, String)
)
PLACED_ON = func.substr(PLACED_AT_TEXT, 1, 10)


class OrderRepository(TenantScopedRepository[Order]):
    def __init__(self, session: AsyncSession, tenant_id: str):
        super().__init__(Order, session, tenant_id)

    async def get_by_shopify_id(self, shopify_order_id: str) -> Optional[Order]:
        stmt = select(Order).where(
            Order.tenant_id == self.tenant_id,
            Order.shopify_order_id == shopify_order_id,
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def upsert(self, data: Dict[str, Any]) -> Order:
        clean = dict(data)
        if "total_price" in clean:
            clean["total_price"] = safe_decimal(clean["total_price"], default=Decimal("0.00"))
        if "order_number" in clean:
            clean["order_number"] = safe_str(clean["order_number"], max_length=100, default="Unknown")
        if "email" in clean:
            clean["email"] = safe_str(clean["email"], max_length=255)
        if "currency" in clean:
            clean["currency"] = safe_str(clean["currency"], max_length=10, default="USD")
        if "financial_status" in clean:
            clean["financial_status"] = safe_str(clean["financial_status"], max_length=50, default="UNKNOWN")
        if "fulfillment_status" in clean:
            clean["fulfillment_status"] = safe_str(clean["fulfillment_status"], max_length=50, default="UNFULFILLED")

        shopify_id = str(clean["shopify_order_id"])
        existing = await self.get_by_shopify_id(shopify_id)
        if existing:
            for k, v in clean.items():
                if k not in ("id", "tenant_id", "created_at"):
                    setattr(existing, k, v)
            await self.session.flush()
            return existing
        else:
            return await self.create(**clean)

    async def get_revenue_by_currency(self) -> List[Tuple[str, int, Decimal]]:
        """(currency, order count, gross total) of connected stores, busiest first."""
        stmt = (
            select(Order.currency, func.count(Order.id), func.sum(Order.total_price))
            .where(Order.tenant_id == self.tenant_id, self.store_filter())
            .group_by(Order.currency)
            .order_by(func.count(Order.id).desc(), Order.currency)
        )
        res = await self.session.execute(stmt)
        return [(c, n, Decimal(str(total or 0))) for c, n, total in res.all()]

    async def get_daily_totals(
        self, since: str, currency: str
    ) -> Dict[str, Tuple[int, Decimal]]:
        """Orders and sales of connected stores per UTC day (YYYY-MM-DD) since `since`."""
        days = (
            select(PLACED_ON.label("day"), Order.total_price)
            .where(
                Order.tenant_id == self.tenant_id,
                self.store_filter(),
                Order.currency == currency,
                PLACED_ON >= since,
            )
            .subquery()
        )
        stmt = select(
            days.c.day, func.count(), func.sum(days.c.total_price)
        ).group_by(days.c.day)
        res = await self.session.execute(stmt)
        return {day: (n, Decimal(str(total or 0))) for day, n, total in res.all()}
