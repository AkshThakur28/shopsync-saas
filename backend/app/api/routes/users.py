from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_user, get_current_tenant_id, require_role
from app.models.user import User
from app.models.membership import TenantMembership, TenantRole
from app.services.auth_service import AuthService
from app.services.tenant_service import TenantService
from app.schemas.auth import UserProfileResponse, UpdateProfileRequest
from app.schemas.tenant import TenantMemberResponse, UpdateRoleRequest

router = APIRouter(prefix="/users", tags=["Users"])


@router.patch(
    "/me",
    response_model=UserProfileResponse,
    summary="Update Profile Settings",
    description="Update current user's name, email, or password (changing the password requires the current one).",
)
async def update_my_profile(
    req: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> UserProfileResponse:
    auth_service = AuthService(session)
    return await auth_service.update_profile(current_user.id, tenant_id, req)


@router.patch(
    "/{user_id}/role",
    response_model=TenantMemberResponse,
    summary="Update User Role",
    description="Direct route to update user role within current tenant (Requires OWNER).",
)
async def update_user_role(
    user_id: str,
    req: UpdateRoleRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(require_role([TenantRole.OWNER])),
    session: AsyncSession = Depends(get_db),
) -> TenantMemberResponse:
    service = TenantService(session)
    return await service.update_member_role(tenant_id, user_id, membership.user_id, req)
