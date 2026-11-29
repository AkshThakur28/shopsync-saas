from sqlalchemy import Column, String, Boolean, DateTime, UniqueConstraint
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin


class ShopifyStore(Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin):
    """Represents a connected Shopify store belonging to a tenant."""
    __tablename__ = "shopify_stores"

    shop_domain = Column(String(255), nullable=False, index=True)
    access_token_encrypted = Column(String(512), nullable=False)
    scope = Column(String(512), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    is_demo = Column(Boolean, default=False, nullable=False)
    installed_at = Column(DateTime(timezone=True), nullable=True)
    uninstalled_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    tenant = relationship("Tenant", back_populates="stores")
    products = relationship(
        "Product", back_populates="store", cascade="all, delete-orphan"
    )
    orders = relationship(
        "Order", back_populates="store", cascade="all, delete-orphan"
    )
    customers = relationship(
        "Customer", back_populates="store", cascade="all, delete-orphan"
    )
    sync_logs = relationship(
        "SyncLog", back_populates="store", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("tenant_id", "shop_domain", name="uq_tenant_shop_domain"),
    )
