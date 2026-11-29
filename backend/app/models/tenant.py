from sqlalchemy import Column, String, Index
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin


class Tenant(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Represents a business/organization tenant."""
    __tablename__ = "tenants"

    name = Column(String(255), nullable=False)
    slug = Column(String(100), unique=True, nullable=False, index=True)
    status = Column(String(50), default="ACTIVE", nullable=False)  # ACTIVE, SUSPENDED

    # Relationships
    memberships = relationship(
        "TenantMembership", back_populates="tenant", cascade="all, delete-orphan"
    )
    stores = relationship(
        "ShopifyStore", back_populates="tenant", cascade="all, delete-orphan"
    )
    products = relationship(
        "Product", back_populates="tenant", cascade="all, delete-orphan"
    )
    orders = relationship(
        "Order", back_populates="tenant", cascade="all, delete-orphan"
    )
    customers = relationship(
        "Customer", back_populates="tenant", cascade="all, delete-orphan"
    )
    sync_logs = relationship(
        "SyncLog", back_populates="tenant", cascade="all, delete-orphan"
    )
