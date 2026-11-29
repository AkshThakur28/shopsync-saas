import asyncio
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import List
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status
from app.core.security import get_password_hash, verify_password
from app.db.session import set_invitation_rls_context, set_tenant_rls_context
from app.models.invitation import TenantInvitation
from app.models.membership import TenantRole
from app.repositories.tenant_repo import TenantRepository
from app.repositories.user_repo import UserRepository, TenantMembershipRepository
from app.repositories.invitation_repo import InvitationRepository
from app.services.auth_service import build_token_response
from app.services.email_service import send_invitation_email
from app.schemas.common import SuccessResponse
from app.schemas.auth import TokenResponse
from app.schemas.tenant import (
    TenantResponse,
    TenantMemberResponse,
    UpdateRoleRequest,
    CreateMemberRequest,
    UpdateMemberRequest,
    SendInvitationRequest,
    InvitationResponse,
    InvitationDetailsResponse,
    AcceptInvitationRequest,
)


class TenantService:
    def __init__(self, session: AsyncSession):
        self.session = session
        self.tenant_repo = TenantRepository(session)
        self.user_repo = UserRepository(session)
        self.membership_repo = TenantMembershipRepository(session)
        self.invitation_repo = InvitationRepository(session)

    async def get_tenant(self, tenant_id: str) -> TenantResponse:
        tenant = await self.tenant_repo.get_by_id(tenant_id)
        if not tenant:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
        return TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            status=tenant.status,
            created_at=tenant.created_at,
        )

    async def list_members(self, tenant_id: str) -> List[TenantMemberResponse]:
        memberships = await self.membership_repo.list_by_tenant(tenant_id)
        return [
            TenantMemberResponse(
                membership_id=m.id,
                user_id=m.user_id,
                email=m.user.email,
                full_name=m.user.full_name,
                role=m.role,
                is_active=m.is_active,
                joined_at=m.created_at,
            )
            for m in memberships
        ]

    async def create_member(
        self, tenant_id: str, actor_role: TenantRole, req: CreateMemberRequest
    ) -> TenantMemberResponse:
        """Manual member creation directly without email flow (RBAC: OWNER or ADMIN)."""
        if actor_role not in (TenantRole.OWNER, TenantRole.ADMIN):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only OWNER or ADMIN may create team members",
            )
        if req.role == TenantRole.OWNER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot create an OWNER through manual member creation",
            )
        if actor_role == TenantRole.ADMIN and req.role != TenantRole.MEMBER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="ADMIN users can only create MEMBER accounts",
            )

        clean_email = req.email.lower().strip()
        clean_name = req.full_name.strip()
        if len(clean_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Full name must be at least 2 characters",
            )
        if len(req.password) < 8:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Password must be at least 8 characters long",
            )

        existing_user = await self.user_repo.get_by_email(clean_email)
        if existing_user:
            existing_m = await self.membership_repo.get_membership(tenant_id, existing_user.id)
            if existing_m:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="User is already a member of this organization",
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="An account with this email address already exists. To add an existing user, send them an invitation.",
            )

        user = await self.user_repo.create(
            email=clean_email,
            hashed_password=get_password_hash(req.password),
            full_name=clean_name,
            is_active=True,
        )

        membership = await self.membership_repo.create(
            tenant_id=tenant_id,
            user_id=user.id,
            role=req.role,
            is_active=True,
        )
        await self.session.commit()

        return TenantMemberResponse(
            membership_id=membership.id,
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=membership.role,
            is_active=membership.is_active,
            joined_at=membership.created_at,
        )

    async def update_member(
        self,
        tenant_id: str,
        target_user_id: str,
        actor_user_id: str,
        actor_role: TenantRole,
        req: UpdateMemberRequest,
    ) -> TenantMemberResponse:
        """Edit an organization member's name, email, password, or role (RBAC protected)."""
        if actor_role not in (TenantRole.OWNER, TenantRole.ADMIN):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only OWNER or ADMIN may edit member accounts",
            )

        membership = await self.membership_repo.get_membership(tenant_id, target_user_id)
        if not membership:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Member not found in this organization",
            )

        # OWNER accounts cannot be modified by other members
        if membership.role == TenantRole.OWNER and target_user_id != actor_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Organization OWNER accounts cannot be modified by other members",
            )

        # ADMIN can only manage MEMBER accounts
        if actor_role == TenantRole.ADMIN:
            if membership.role != TenantRole.MEMBER:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="ADMIN can only edit MEMBER accounts",
                )
            if req.role is not None and req.role != TenantRole.MEMBER:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="ADMIN can only assign the MEMBER role",
                )

        # Prevent OWNER from demoting themselves
        if actor_role == TenantRole.OWNER and target_user_id == actor_user_id:
            if req.role is not None and req.role != TenantRole.OWNER:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="You cannot demote yourself from the OWNER role",
                )
            if req.password:
                # Otherwise a stolen session could change the password without
                # knowing the current one.
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Change your own password from profile settings",
                )

        user = await self.user_repo.get_by_id(target_user_id)
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User account not found",
            )

        # 1. Update Full Name
        if req.full_name is not None and req.full_name.strip():
            user.full_name = req.full_name.strip()

        # 2. Update Role
        if req.role is not None:
            if req.role == TenantRole.OWNER and actor_role != TenantRole.OWNER:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only an OWNER may assign the OWNER role",
                )
            membership.role = req.role

        # 3. Update Email (with multi-tenant safety guard)
        if req.email is not None:
            clean_new_email = req.email.lower().strip()
            if clean_new_email != user.email:
                user_memberships = await self.membership_repo.list_by_user(target_user_id)
                if len(user_memberships) > 1:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Cannot change email for a user with active memberships across multiple organizations",
                    )
                conflict = await self.user_repo.get_by_email(clean_new_email)
                if conflict and conflict.id != user.id:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Email address is already in use by another account",
                    )
                user.email = clean_new_email

        # 4. Reset Password (with multi-tenant safety guard)
        if req.password is not None and req.password.strip():
            if len(req.password) < 8:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Password must be at least 8 characters long",
                )
            user_memberships = await self.membership_repo.list_by_user(target_user_id)
            if len(user_memberships) > 1:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot reset password for a multi-tenant user; user must change password via their own profile",
                )
            user.hashed_password = get_password_hash(req.password)

        await self.session.commit()
        await self.session.refresh(membership)

        return TenantMemberResponse(
            membership_id=membership.id,
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=membership.role,
            is_active=membership.is_active,
            joined_at=membership.created_at,
        )

    async def send_invitation(
        self,
        tenant_id: str,
        actor_user_id: str,
        actor_role: TenantRole,
        req: SendInvitationRequest,
    ) -> InvitationResponse:
        """Create and send an email invitation with expiring secure token."""
        if actor_role not in (TenantRole.OWNER, TenantRole.ADMIN):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only OWNER or ADMIN may send invitations",
            )
        if req.role == TenantRole.OWNER and actor_role != TenantRole.OWNER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only an OWNER may assign the OWNER role",
            )
        if actor_role == TenantRole.ADMIN and req.role != TenantRole.MEMBER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="ADMIN can only invite MEMBER accounts",
            )

        clean_email = req.email.lower().strip()

        # Check existing membership
        existing_user = await self.user_repo.get_by_email(clean_email)
        if existing_user:
            m = await self.membership_repo.get_membership(tenant_id, existing_user.id)
            if m:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="User is already a member of this organization",
                )

        # Check duplicate active pending invitation
        active_inv = await self.invitation_repo.get_active_by_tenant_and_email(tenant_id, clean_email)
        if active_inv:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="An active invitation already exists for this email address",
            )

        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        expires_at = datetime.now(timezone.utc) + timedelta(hours=48)

        tenant = await self.tenant_repo.get_by_id(tenant_id)
        tenant_name = tenant.name if tenant else "ShopSync Workspace"

        # Persist (uncommitted) before sending, so a delivered link is never missing
        # its row, and roll back if delivery fails. smtplib blocks, hence the thread.
        invitation = await self.invitation_repo.create(
            tenant_id=tenant_id,
            email=clean_email,
            role=req.role,
            token_hash=token_hash,
            expires_at=expires_at,
            invited_by_user_id=actor_user_id,
        )
        try:
            await asyncio.to_thread(
                send_invitation_email,
                recipient_email=clean_email,
                tenant_name=tenant_name,
                raw_token=raw_token,
                role=req.role.value,
            )
        except RuntimeError as exc:
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            )
        await self.session.commit()

        return InvitationResponse(
            id=invitation.id,
            tenant_id=invitation.tenant_id,
            email=invitation.email,
            role=invitation.role,
            expires_at=invitation.expires_at,
            created_at=invitation.created_at,
        )

    async def _load_invitation(
        self, raw_token: str, for_update: bool = False
    ) -> TenantInvitation:
        """
        Load a usable invitation for an anonymous caller.

        RLS hides invitations until a tenant is known, so the token hash first
        resolves the tenant (policy tenant_invitations_token_lookup), then the row is
        read, and optionally locked, inside that tenant.
        """
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        await set_invitation_rls_context(self.session, token_hash)
        tenant_id = await self.invitation_repo.get_tenant_id_by_token_hash(token_hash)
        inv = None
        if tenant_id:
            await set_tenant_rls_context(self.session, tenant_id)
            inv = await self.invitation_repo.get_by_token_hash(token_hash, for_update=for_update)
        if not inv:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Invalid invitation token",
            )
        if inv.is_accepted:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This invitation has already been accepted",
            )
        if inv.is_expired:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This invitation has expired",
            )
        return inv

    async def get_invitation_details(self, raw_token: str) -> InvitationDetailsResponse:
        """Validate token and retrieve invitation metadata for acceptance view."""
        inv = await self._load_invitation(raw_token)
        tenant = await self.tenant_repo.get_by_id(inv.tenant_id)
        existing_user = await self.user_repo.get_by_email(inv.email)
        return InvitationDetailsResponse(
            id=inv.id,
            email=inv.email,
            role=inv.role,
            tenant_id=inv.tenant_id,
            tenant_name=tenant.name if tenant else "ShopSync Organization",
            expires_at=inv.expires_at,
            is_expired=inv.is_expired,
            account_exists=existing_user is not None,
        )

    async def accept_invitation(self, req: AcceptInvitationRequest) -> TokenResponse:
        """
        Accept an invitation and issue a token for the inviting tenant.

        The invitation row stays locked until commit, so of two concurrent requests
        the second waits and then sees accepted_at already set.
        """
        inv = await self._load_invitation(req.token, for_update=True)
        clean_name = req.full_name.strip()
        if len(clean_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Full name must be at least 2 characters",
            )

        user = await self.user_repo.get_by_email(inv.email)
        if not user:
            user = await self.user_repo.create(
                email=inv.email,
                hashed_password=get_password_hash(req.password),
                full_name=clean_name,
                is_active=True,
            )
        else:
            # The account may belong to other tenants: an invitation link adds a
            # membership, it must never replace that account's credentials.
            if not user.is_active:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="User account is inactive",
                )
            if not verify_password(req.password, user.hashed_password):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="An account with this email already exists. Enter its current password to join.",
                )

        membership = await self.membership_repo.get_membership(inv.tenant_id, user.id)
        if not membership:
            membership = await self.membership_repo.create(
                tenant_id=inv.tenant_id,
                user_id=user.id,
                role=inv.role,
                is_active=True,
            )
        else:
            # Keeps its role: a stale invitation must not promote or demote someone
            # who was added in the meantime.
            membership.is_active = True

        inv.accepted_at = datetime.now(timezone.utc)
        tenant = await self.tenant_repo.get_by_id(inv.tenant_id)
        await self.session.commit()
        return build_token_response(user, tenant, membership.role)

    async def update_member_role(
        self, tenant_id: str, target_user_id: str, actor_user_id: str, req: UpdateRoleRequest
    ) -> TenantMemberResponse:
        """Update the role of an existing member (route requires OWNER)."""
        membership = await self.membership_repo.get_membership(tenant_id, target_user_id)
        if not membership:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Membership not found for this tenant",
            )
        if target_user_id == actor_user_id and req.role != TenantRole.OWNER:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot demote yourself from the OWNER role",
            )
        if membership.role == TenantRole.OWNER and target_user_id != actor_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Organization OWNER accounts cannot be modified by other members",
            )

        membership.role = req.role
        await self.session.commit()

        user = await self.user_repo.get_by_id(target_user_id)
        return TenantMemberResponse(
            membership_id=membership.id,
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=membership.role,
            is_active=membership.is_active,
            joined_at=membership.created_at,
        )

    async def remove_member(
        self, tenant_id: str, target_user_id: str, actor_user_id: str, actor_role: TenantRole
    ) -> SuccessResponse:
        """Remove a member from the organization (RBAC: OWNER can remove ADMIN/MEMBER, ADMIN can remove MEMBER)."""
        if actor_role not in (TenantRole.OWNER, TenantRole.ADMIN):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only OWNER or ADMIN may remove members",
            )

        if target_user_id == actor_user_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot remove yourself from the organization",
            )

        membership = await self.membership_repo.get_membership(tenant_id, target_user_id)
        if not membership:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Member not found in this organization",
            )

        if membership.role == TenantRole.OWNER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Organization OWNER cannot be removed",
            )

        if actor_role == TenantRole.ADMIN and membership.role != TenantRole.MEMBER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="ADMIN can only remove MEMBER users",
            )

        await self.membership_repo.delete(membership)
        await self.session.commit()

        return SuccessResponse(
            success=True,
            message="Member successfully removed from organization.",
        )
