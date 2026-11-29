from typing import List, Optional
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user import User
from app.models.membership import TenantMembership, TenantRole
from app.repositories.base import BaseRepository


class UserRepository(BaseRepository[User]):
    def __init__(self, session: AsyncSession):
        super().__init__(User, session)

    async def get_by_email(self, email: str) -> Optional[User]:
        stmt = (
            select(User)
            .options(selectinload(User.memberships))
            .where(User.email == email.lower().strip())
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_with_memberships(self, user_id: str) -> Optional[User]:
        stmt = (
            select(User)
            .options(
                selectinload(User.memberships).selectinload(TenantMembership.tenant)
            )
            .where(User.id == user_id)
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()


class TenantMembershipRepository(BaseRepository[TenantMembership]):
    def __init__(self, session: AsyncSession):
        super().__init__(TenantMembership, session)

    async def get_membership(
        self, tenant_id: str, user_id: str
    ) -> Optional[TenantMembership]:
        stmt = (
            select(TenantMembership)
            .options(selectinload(TenantMembership.tenant))
            .where(
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.user_id == user_id,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def list_by_tenant(self, tenant_id: str) -> List[TenantMembership]:
        stmt = (
            select(TenantMembership)
            .options(selectinload(TenantMembership.user))
            .where(TenantMembership.tenant_id == tenant_id)
            .order_by(TenantMembership.created_at.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def list_by_user(self, user_id: str) -> List[TenantMembership]:
        stmt = select(TenantMembership).where(TenantMembership.user_id == user_id)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())
