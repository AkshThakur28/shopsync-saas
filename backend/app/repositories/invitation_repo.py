from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.invitation import TenantInvitation
from app.models.membership import TenantRole


class InvitationRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def create(
        self,
        tenant_id: str,
        email: str,
        role: TenantRole,
        token_hash: str,
        expires_at: datetime,
        invited_by_user_id: Optional[str] = None,
    ) -> TenantInvitation:
        invitation = TenantInvitation(
            tenant_id=tenant_id,
            email=email.lower().strip(),
            role=role,
            token_hash=token_hash,
            expires_at=expires_at,
            invited_by_user_id=invited_by_user_id,
        )
        self.session.add(invitation)
        await self.session.flush()
        return invitation

    async def get_tenant_id_by_token_hash(self, token_hash: str) -> Optional[str]:
        """
        Resolve which tenant an invitation belongs to. Reads only the column (not
        the entity) so a later locked read cannot return a stale cached row.
        """
        stmt = select(TenantInvitation.tenant_id).where(
            TenantInvitation.token_hash == token_hash
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_by_token_hash(
        self, token_hash: str, for_update: bool = False
    ) -> Optional[TenantInvitation]:
        stmt = select(TenantInvitation).where(TenantInvitation.token_hash == token_hash)
        if for_update:
            stmt = stmt.with_for_update()
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_active_by_tenant_and_email(
        self, tenant_id: str, email: str
    ) -> Optional[TenantInvitation]:
        now = datetime.now(timezone.utc)
        stmt = select(TenantInvitation).where(
            and_(
                TenantInvitation.tenant_id == tenant_id,
                TenantInvitation.email == email.lower().strip(),
                TenantInvitation.accepted_at.is_(None),
                TenantInvitation.expires_at > now,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()
