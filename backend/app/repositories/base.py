from typing import Any, Generic, List, Optional, Type, TypeVar
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.base import Base
from app.models.store import ShopifyStore

ModelType = TypeVar("ModelType", bound=Base)


class BaseRepository(Generic[ModelType]):
    """Generic repository providing core asynchronous CRUD operations."""

    def __init__(self, model: Type[ModelType], session: AsyncSession):
        self.model = model
        self.session = session

    async def get_by_id(self, id: str) -> Optional[ModelType]:
        stmt = select(self.model).where(self.model.id == id)
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def create(self, **kwargs: Any) -> ModelType:
        instance = self.model(**kwargs)
        self.session.add(instance)
        await self.session.flush()
        return instance

    async def delete(self, instance: ModelType) -> None:
        await self.session.delete(instance)
        await self.session.flush()


class TenantScopedRepository(BaseRepository[ModelType]):
    """
    CRITICAL SECURITY LAYER:
    TenantScopedRepository strictly enforces that every query is constrained
    by tenant_id. Cross-tenant leakage is prevented at the query level.
    """

    def __init__(self, model: Type[ModelType], session: AsyncSession, tenant_id: str):
        super().__init__(model, session)
        if not tenant_id:
            raise ValueError("TenantScopedRepository requires a valid non-empty tenant_id")
        self.tenant_id = tenant_id

    def store_filter(self, store_id: Optional[str] = None) -> Any:
        """
        Condition for records that belong to a store: one store if it is named, even
        a disconnected one (its history is kept), otherwise connected stores only.
        """
        if store_id:
            return self.model.store_id == store_id.strip()
        return self.model.store_id.in_(
            select(ShopifyStore.id).where(
                ShopifyStore.tenant_id == self.tenant_id,
                ShopifyStore.is_active.is_(True),
            )
        )

    async def get_by_id(self, id: str) -> Optional[ModelType]:
        stmt = select(self.model).where(
            self.model.id == id,
            self.model.tenant_id == self.tenant_id,
        )
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def list(
        self,
        skip: int = 0,
        limit: int = 50,
        order_by: Any = None,
        filters: Optional[List[Any]] = None,
    ) -> List[ModelType]:
        stmt = select(self.model).where(self.model.tenant_id == self.tenant_id)
        if filters:
            for f in filters:
                stmt = stmt.where(f)
        # Rows written by one sync share a created_at, so the primary key breaks
        # ties; without it OFFSET pagination could repeat or skip rows.
        primary_order = order_by if order_by is not None else self.model.created_at.desc()
        stmt = stmt.order_by(primary_order, self.model.id)
        stmt = stmt.offset(skip).limit(limit)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def count(self, filters: Optional[List[Any]] = None) -> int:
        stmt = select(func.count()).select_from(self.model).where(
            self.model.tenant_id == self.tenant_id
        )
        if filters:
            for f in filters:
                stmt = stmt.where(f)
        result = await self.session.execute(stmt)
        return result.scalar() or 0

    async def create(self, **kwargs: Any) -> ModelType:
        # Enforce current tenant_id on every insert
        kwargs["tenant_id"] = self.tenant_id
        return await super().create(**kwargs)
