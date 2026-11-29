from typing import List, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.security import decode_access_token
from app.db.session import get_db, set_tenant_rls_context
from app.models.user import User
from app.models.membership import TenantMembership, TenantRole
from app.repositories.user_repo import UserRepository, TenantMembershipRepository

bearer_scheme = HTTPBearer(
    auto_error=False,
    description="Paste the access_token returned by /auth/login or /auth/register.",
)


async def get_current_token_payload(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict:
    """Extract and validate JWT payload."""
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_access_token(credentials.credentials)
    if not payload or not payload.get("sub") or not payload.get("tenant_id"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


async def get_current_user(
    payload: dict = Depends(get_current_token_payload),
    session: AsyncSession = Depends(get_db),
) -> User:
    """Load authenticated user from database."""
    user_id = payload.get("sub")
    user_repo = UserRepository(session)
    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User no longer exists",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )
    return user


async def get_current_membership(
    payload: dict = Depends(get_current_token_payload),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> TenantMembership:
    """
    Verify, against the database, that the user is still an active member of an
    active tenant. The role used for authorization comes from this row, never from
    the JWT, so removals and role changes take effect immediately.
    """
    membership_repo = TenantMembershipRepository(session)
    membership = await membership_repo.get_membership(payload["tenant_id"], current_user.id)
    if not membership or not membership.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User does not have an active membership in this tenant organization",
        )
    if membership.tenant.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This organization is not active",
        )
    return membership


async def get_current_tenant_id(
    membership: TenantMembership = Depends(get_current_membership),
    session: AsyncSession = Depends(get_db),
) -> str:
    """
    Returns the caller's tenant_id after the membership check above, and binds the
    request's database session to it for PostgreSQL Row-Level Security.
    """
    await set_tenant_rls_context(session, membership.tenant_id)
    return membership.tenant_id


def require_role(allowed_roles: List[TenantRole]):
    """Role-Based Access Control (RBAC) dependency factory."""
    async def role_checker(
        membership: TenantMembership = Depends(get_current_membership),
    ) -> TenantMembership:
        if membership.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Action requires one of the following roles: {[r.value for r in allowed_roles]}. Current role: {membership.role.value}",
            )
        return membership

    return role_checker
