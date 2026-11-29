from typing import List, Union
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.dependencies.auth import (
    get_current_tenant_id,
    get_current_membership,
    require_role,
)
from app.models.membership import TenantMembership, TenantRole
from app.services.tenant_service import TenantService
from app.schemas.common import SuccessResponse
from app.schemas.tenant import (
    TenantResponse,
    TenantMemberResponse,
    InviteMemberRequest,
    UpdateRoleRequest,
    CreateMemberRequest,
    UpdateMemberRequest,
    SendInvitationRequest,
    InvitationResponse,
)

router = APIRouter(prefix="/tenants", tags=["Tenants & Organization"])


@router.get(
    "/current",
    response_model=TenantResponse,
    summary="Get Current Tenant",
    description="Fetch organization details for the authenticated tenant.",
)
async def get_current_tenant(
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> TenantResponse:
    service = TenantService(session)
    return await service.get_tenant(tenant_id)


@router.get(
    "/members",
    response_model=List[TenantMemberResponse],
    summary="List Organization Members",
    description="List all users who have membership in the current business tenant.",
)
async def list_members(
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
    membership: TenantMembership = Depends(get_current_membership),
) -> List[TenantMemberResponse]:
    service = TenantService(session)
    return await service.list_members(tenant_id)


@router.post(
    "/members",
    response_model=TenantMemberResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Manual Add Member",
    description="Directly create and add a new member with password (Requires OWNER or ADMIN).",
)
async def create_member(
    req: CreateMemberRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> TenantMemberResponse:
    service = TenantService(session)
    return await service.create_member(tenant_id, membership.role, req)


@router.patch(
    "/members/{user_id}",
    response_model=TenantMemberResponse,
    summary="Edit Member Account",
    description="Update an organization member's name, email, password, or role (Requires OWNER or ADMIN).",
)
async def update_member(
    user_id: str,
    req: UpdateMemberRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> TenantMemberResponse:
    service = TenantService(session)
    return await service.update_member(
        tenant_id=tenant_id,
        target_user_id=user_id,
        actor_user_id=membership.user_id,
        actor_role=membership.role,
        req=req,
    )


@router.post(
    "/invitations/send",
    response_model=InvitationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Send Email Invitation",
    description="Generate secure expiring token and deliver invitation email via SMTP (Requires OWNER or ADMIN).",
)
async def send_email_invitation(
    req: SendInvitationRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> InvitationResponse:
    service = TenantService(session)
    return await service.send_invitation(
        tenant_id=tenant_id,
        actor_user_id=membership.user_id,
        actor_role=membership.role,
        req=req,
    )


@router.post(
    "/invitations",
    status_code=status.HTTP_201_CREATED,
    summary="Invite/Add Member (Adaptive)",
    response_model=Union[TenantMemberResponse, InvitationResponse],
    description="Creates the account directly when full_name and initial_password are given; otherwise sends an email invitation.",
)
async def invite_member(
    req: Union[InviteMemberRequest, SendInvitationRequest],
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
):
    service = TenantService(session)
    if isinstance(req, InviteMemberRequest):
        return await service.create_member(
            tenant_id,
            membership.role,
            CreateMemberRequest(
                full_name=req.full_name,
                email=req.email,
                password=req.initial_password,
                role=req.role,
            ),
        )
    return await service.send_invitation(
        tenant_id=tenant_id,
        actor_user_id=membership.user_id,
        actor_role=membership.role,
        req=req,
    )


@router.patch(
    "/members/{user_id}/role",
    response_model=TenantMemberResponse,
    summary="Update Member Role",
    description="Update an organization member's role (Requires OWNER role).",
)
async def update_member_role(
    user_id: str,
    req: UpdateRoleRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(require_role([TenantRole.OWNER])),
    session: AsyncSession = Depends(get_db),
) -> TenantMemberResponse:
    service = TenantService(session)
    return await service.update_member_role(tenant_id, user_id, membership.user_id, req)


@router.delete(
    "/members/{user_id}",
    response_model=SuccessResponse,
    status_code=status.HTTP_200_OK,
    summary="Remove Organization Member",
    description="Remove a member from the organization (OWNER can remove ADMIN/MEMBER, ADMIN can remove MEMBER only).",
)
async def remove_member(
    user_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role([TenantRole.OWNER, TenantRole.ADMIN])
    ),
    session: AsyncSession = Depends(get_db),
) -> SuccessResponse:
    service = TenantService(session)
    return await service.remove_member(
        tenant_id=tenant_id,
        target_user_id=user_id,
        actor_user_id=membership.user_id,
        actor_role=membership.role,
    )
