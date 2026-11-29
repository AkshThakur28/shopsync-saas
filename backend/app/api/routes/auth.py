from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import get_current_user, get_current_tenant_id
from app.models.user import User
from app.services.auth_service import AuthService
from app.services.tenant_service import TenantService
from app.schemas.auth import (
    RegisterRequest,
    LoginRequest,
    SwitchTenantRequest,
    TokenResponse,
    UserProfileResponse,
    UpdateProfileRequest,
)
from app.schemas.tenant import InvitationDetailsResponse, AcceptInvitationRequest
from app.schemas.common import SuccessResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register Business & Owner",
    description="Creates a new business tenant, registers the initial user as OWNER, and returns a tenant-scoped JWT.",
)
async def register(
    req: RegisterRequest, session: AsyncSession = Depends(get_db)
) -> TokenResponse:
    auth_service = AuthService(session)
    return await auth_service.register_business(req)


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="User Login",
    description="Authenticate with email and password to receive a tenant-scoped JWT.",
)
async def login(
    req: LoginRequest, session: AsyncSession = Depends(get_db)
) -> TokenResponse:
    auth_service = AuthService(session)
    return await auth_service.login(req)


@router.get(
    "/me",
    response_model=UserProfileResponse,
    summary="Current User Profile",
    description="Get authenticated user identity, active tenant organization, and associated memberships.",
)
async def get_me(
    current_user: User = Depends(get_current_user),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> UserProfileResponse:
    auth_service = AuthService(session)
    return await auth_service.get_profile(current_user.id, tenant_id)


@router.patch(
    "/me",
    response_model=UserProfileResponse,
    summary="Update Profile Settings",
    description="Update authenticated user's name, email, or password.",
)
async def update_me(
    req: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> UserProfileResponse:
    auth_service = AuthService(session)
    return await auth_service.update_profile(current_user.id, tenant_id, req)


@router.post(
    "/logout",
    response_model=SuccessResponse,
    summary="User Logout",
    description="Logs out the user (stateless JWT client-side invalidation).",
)
async def logout(current_user: User = Depends(get_current_user)) -> SuccessResponse:
    return SuccessResponse(success=True, message="Successfully logged out.")


@router.post(
    "/switch-tenant",
    response_model=TokenResponse,
    summary="Switch Active Tenant",
    description="Exchange the current token for one scoped to another tenant the user belongs to.",
)
async def switch_tenant(
    req: SwitchTenantRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> TokenResponse:
    auth_service = AuthService(session)
    return await auth_service.switch_tenant(current_user, req.tenant_id)


@router.get(
    "/invitations/{token}",
    response_model=InvitationDetailsResponse,
    summary="Get Invitation Details",
    description="Public endpoint to validate an invitation token and view workspace metadata.",
)
async def get_invitation_details(
    token: str, session: AsyncSession = Depends(get_db)
) -> InvitationDetailsResponse:
    service = TenantService(session)
    return await service.get_invitation_details(token)


@router.post(
    "/invitations/accept",
    response_model=TokenResponse,
    summary="Accept Invitation",
    description="Public endpoint to accept workspace invitation, set account password, and sign in.",
)
async def accept_invitation(
    req: AcceptInvitationRequest, session: AsyncSession = Depends(get_db)
) -> TokenResponse:
    service = TenantService(session)
    return await service.accept_invitation(req)
