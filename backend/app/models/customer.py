from typing import Optional
from sqlalchemy import Column, String, Integer, Numeric, ForeignKey, JSON, UniqueConstraint
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin


class Customer(Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin):
    """Represents a synchronized Shopify customer."""
    __tablename__ = "customers"

    store_id = Column(
        String(36),
        ForeignKey("shopify_stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shopify_customer_id = Column(String(100), nullable=False, index=True)
    first_name = Column(String(255), nullable=True)
    last_name = Column(String(255), nullable=True)
    email = Column(String(255), nullable=True)
    phone = Column(String(50), nullable=True)
    orders_count = Column(Integer, default=0, nullable=False)
    total_spent = Column(Numeric(12, 2), default=0.00, nullable=False)
    raw_data = Column(JSON, nullable=True)

    # Relationships
    tenant = relationship("Tenant", back_populates="customers")
    store = relationship("ShopifyStore", back_populates="customers")

    @property
    def currency(self) -> Optional[str]:
        """Currency Shopify reported for total_spent, if any (not FX-normalized)."""
        spent = (self.raw_data or {}).get("amountSpent")
        code = spent.get("currencyCode") if isinstance(spent, dict) else None
        return code if isinstance(code, str) else None

    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "shopify_customer_id", name="uq_tenant_shopify_customer"
        ),
    )
