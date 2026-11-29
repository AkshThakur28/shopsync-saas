from datetime import datetime
from sqlalchemy import Column, String, Numeric, ForeignKey, JSON, UniqueConstraint
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin


class Order(Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin):
    """Represents a synchronized Shopify order."""
    __tablename__ = "orders"

    store_id = Column(
        String(36),
        ForeignKey("shopify_stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shopify_order_id = Column(String(100), nullable=False, index=True)
    order_number = Column(String(100), nullable=False)
    email = Column(String(255), nullable=True)
    total_price = Column(Numeric(12, 2), default=0.00, nullable=False)
    currency = Column(String(10), default="USD", nullable=False)
    financial_status = Column(String(50), default="PAID", nullable=False)
    fulfillment_status = Column(String(50), default="UNFULFILLED", nullable=True)
    raw_data = Column(JSON, nullable=True)

    # Relationships
    tenant = relationship("Tenant", back_populates="orders")
    store = relationship("ShopifyStore", back_populates="orders")

    @property
    def placed_at(self) -> datetime:
        """When the order was placed in Shopify; falls back to the first sync time."""
        raw = (self.raw_data or {}).get("createdAt")
        if isinstance(raw, str):
            try:
                return datetime.fromisoformat(raw.replace("Z", "+00:00"))
            except ValueError:
                pass
        return self.created_at

    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "shopify_order_id", name="uq_tenant_shopify_order"
        ),
    )
