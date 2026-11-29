from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field
from app.models.membership import TenantRole

EMAIL_REGEX = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class TenantResponse(BaseModel):
    id: str
    name: str
    slug: str
    status: str
    created_at: datetime


class TenantMemberResponse(BaseModel):
    membership_id: str
    user_id: str
    email: str
    full_name: str
    role: TenantRole
    is_active: bool
    joined_at: datetime


class InviteMemberRequest(BaseModel):
    email: str = Field(..., pattern=EMAIL_REGEX, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=100)
    role: TenantRole = TenantRole.MEMBER
    initial_password: str = Field(..., min_length=8, max_length=128)


class UpdateRoleRequest(BaseModel):
    role: TenantRole


class CreateMemberRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., pattern=EMAIL_REGEX, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    role: TenantRole = TenantRole.MEMBER


class UpdateMemberRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=100)
    email: Optional[str] = Field(None, pattern=EMAIL_REGEX, max_length=255)
    role: Optional[TenantRole] = None
    password: Optional[str] = Field(None, min_length=8, max_length=128)


class SendInvitationRequest(BaseModel):
    email: str = Field(..., pattern=EMAIL_REGEX, max_length=255)
    role: TenantRole = TenantRole.MEMBER


class InvitationResponse(BaseModel):
    id: str
    tenant_id: str
    email: str
    role: TenantRole
    expires_at: datetime
    created_at: datetime


class InvitationDetailsResponse(BaseModel):
    id: str
    email: str
    role: TenantRole
    tenant_id: str
    tenant_name: str
    expires_at: datetime
    is_expired: bool
    # True when the invited email already has an account: the invitee then confirms
    # with their existing password instead of choosing a new one.
    account_exists: bool = False


class AcceptInvitationRequest(BaseModel):
    token: str = Field(..., max_length=128)
    full_name: str = Field(..., min_length=2, max_length=100)
    password: str = Field(..., min_length=8, max_length=128)
