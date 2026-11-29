import re
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status
from app.core.config import settings
from app.core.security import (
    get_password_hash,
    verify_password,
    verify_password_for_unknown_user,
    create_access_token,
)
from app.models.tenant import Tenant
from app.models.user import User
from app.models.membership import TenantMembership, TenantRole
from app.repositories.tenant_repo import TenantRepository
from app.repositories.user_repo import UserRepository, TenantMembershipRepository
from app.schemas.auth import (
    RegisterRequest,
    LoginRequest,
    TokenResponse,
    UserProfileResponse,
    UpdateProfileRequest,
    UserBrief,
    TenantBrief,
    MembershipInfo,
)


def _slugify(text: str) -> str:
    slug = re.sub(r"[^\w\s-]", "", text.lower().strip())
    return re.sub(r"[-\s]+", "-", slug)[:90]


def build_token_response(user: User, tenant: Tenant, role: TenantRole) -> TokenResponse:
    """Issue a tenant-scoped access token with the matching response body."""
    token = create_access_token(
        {
            "sub": user.id,
            "email": user.email,
            "tenant_id": tenant.id,
            "role": role.value,
        }
    )
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserBrief(id=user.id, email=user.email, full_name=user.full_name),
        tenant=TenantBrief(
            id=tenant.id, name=tenant.name, slug=tenant.slug, status=tenant.status
        ),
        role=role,
    )


class AuthService:
    def __init__(self, session: AsyncSession):
        self.session = session
        self.tenant_repo = TenantRepository(session)
        self.user_repo = UserRepository(session)
        self.membership_repo = TenantMembershipRepository(session)

    async def register_business(self, req: RegisterRequest) -> TokenResponse:
        """Register a new business tenant and its initial OWNER user."""
        # Check if user already exists
        existing_user = await self.user_repo.get_by_email(req.email)
        if existing_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A user with this email address already exists",
            )

        # Generate unique tenant slug
        base_slug = _slugify(req.business_name) or "tenant"
        slug = base_slug
        counter = 1
        while await self.tenant_repo.get_by_slug(slug):
            slug = f"{base_slug}-{counter}"
            counter += 1

        # 1. Create Tenant
        tenant = await self.tenant_repo.create(
            name=req.business_name.strip(),
            slug=slug,
            status="ACTIVE",
        )

        # 2. Create User with Argon2 hash
        hashed_password = get_password_hash(req.password)
        user = await self.user_repo.create(
            email=req.email.lower().strip(),
            hashed_password=hashed_password,
            full_name=req.full_name.strip(),
            is_active=True,
        )

        # 3. Create TenantMembership as OWNER
        await self.membership_repo.create(
            tenant_id=tenant.id,
            user_id=user.id,
            role=TenantRole.OWNER,
            is_active=True,
        )

        await self.session.commit()
        return build_token_response(user, tenant, TenantRole.OWNER)

    async def login(self, req: LoginRequest) -> TokenResponse:
        """Authenticate user and return tenant-scoped JWT."""
        user = await self.user_repo.get_by_email(req.email)
        # Hash in both cases so response time does not reveal which emails exist.
        password_ok = (
            verify_password(req.password, user.hashed_password)
            if user
            else verify_password_for_unknown_user(req.password)
        )
        if not user or not password_ok:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User account is inactive",
            )

        # Sign in to the oldest active membership; /auth/switch-tenant reaches others
        user_with_memberships = await self.user_repo.get_with_memberships(user.id)
        usable = sorted(
            (
                m
                for m in user_with_memberships.memberships
                if m.is_active and m.tenant.status == "ACTIVE"
            ),
            key=lambda m: m.created_at,
        )
        if not usable:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User has no associated business tenant",
            )
        return build_token_response(user, usable[0].tenant, usable[0].role)

    async def switch_tenant(self, user: User, tenant_id: str) -> TokenResponse:
        """Issue a token for another tenant the user actively belongs to."""
        membership = await self.membership_repo.get_membership(tenant_id, user.id)
        if (
            not membership
            or not membership.is_active
            or membership.tenant.status != "ACTIVE"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User does not have an active membership in this tenant organization",
            )
        return build_token_response(user, membership.tenant, membership.role)

    async def get_profile(self, user_id: str, active_tenant_id: str) -> UserProfileResponse:
        user = await self.user_repo.get_with_memberships(user_id)
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

        active_tenant = None
        active_role = None
        memberships_info = []

        for m in user.memberships:
            if not m.is_active:
                continue
            t_brief = TenantBrief(id=m.tenant.id, name=m.tenant.name, slug=m.tenant.slug, status=m.tenant.status)
            memberships_info.append(
                MembershipInfo(tenant=t_brief, role=m.role, joined_at=m.created_at)
            )
            if m.tenant_id == active_tenant_id:
                active_tenant = t_brief
                active_role = m.role

        return UserProfileResponse(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_active=user.is_active,
            created_at=user.created_at,
            active_tenant=active_tenant,
            active_role=active_role,
            memberships=memberships_info,
        )

    async def update_profile(
        self, user_id: str, active_tenant_id: str, req: UpdateProfileRequest
    ) -> UserProfileResponse:
        user = await self.user_repo.get_by_id(user_id)
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

        # 1. Update full name
        if req.full_name is not None and req.full_name.strip():
            user.full_name = req.full_name.strip()

        # 2. Update email
        if req.email is not None:
            new_email = req.email.lower().strip()
            if new_email != user.email:
                conflict = await self.user_repo.get_by_email(new_email)
                if conflict and conflict.id != user.id:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Email address is already in use by another account",
                    )
                user.email = new_email

        # 3. Change password
        if req.new_password is not None:
            if not req.current_password:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is required to change password",
                )
            if not verify_password(req.current_password, user.hashed_password):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is incorrect",
                )
            if len(req.new_password) < 8:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="New password must be at least 8 characters long",
                )
            user.hashed_password = get_password_hash(req.new_password)

        await self.session.commit()
        return await self.get_profile(user.id, active_tenant_id)
