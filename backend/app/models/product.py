from sqlalchemy import Column, String, Integer, ForeignKey, JSON, UniqueConstraint
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin


class Product(Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin):
    """Represents a synchronized Shopify product."""
    __tablename__ = "products"

    store_id = Column(
        String(36),
        ForeignKey("shopify_stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shopify_product_id = Column(String(100), nullable=False, index=True)
    title = Column(String(500), nullable=False)
    handle = Column(String(500), nullable=True)
    vendor = Column(String(255), nullable=True)
    product_type = Column(String(255), nullable=True)
    status = Column(String(50), default="ACTIVE", nullable=False)
    variants_count = Column(Integer, default=1, nullable=False)
    raw_data = Column(JSON, nullable=True)

    # Relationships
    tenant = relationship("Tenant", back_populates="products")
    store = relationship("ShopifyStore", back_populates="products")

    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "shopify_product_id", name="uq_tenant_shopify_product"
        ),
    )
