import enum
from sqlalchemy import Column, String, Integer, DateTime, Text, ForeignKey, Enum, func
from sqlalchemy.orm import relationship
from app.db.base import Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin


class SyncResourceType(str, enum.Enum):
    PRODUCTS = "PRODUCTS"
    ORDERS = "ORDERS"
    CUSTOMERS = "CUSTOMERS"
    ALL = "ALL"


class SyncStatus(str, enum.Enum):
    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"
    PARTIAL = "PARTIAL"


class SyncLog(Base, UUIDPrimaryKeyMixin, TimestampMixin, TenantScopedMixin):
    """Auditing record for data synchronization executions."""
    __tablename__ = "sync_logs"

    store_id = Column(
        String(36),
        ForeignKey("shopify_stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    resource_type = Column(
        Enum(SyncResourceType, native_enum=False),
        default=SyncResourceType.ALL,
        nullable=False,
    )
    status = Column(
        Enum(SyncStatus, native_enum=False),
        default=SyncStatus.PENDING,
        nullable=False,
    )
    items_synced = Column(Integer, default=0, nullable=False)
    error_message = Column(Text, nullable=True)
    started_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    tenant = relationship("Tenant", back_populates="sync_logs")
    store = relationship("ShopifyStore", back_populates="sync_logs")
