from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field
from app.models.membership import TenantRole

EMAIL_REGEX = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class RegisterRequest(BaseModel):
    business_name: str = Field(..., min_length=2, max_length=100, description="Business or organization name")
    full_name: str = Field(..., min_length=2, max_length=100, description="User's full name")
    email: str = Field(..., pattern=EMAIL_REGEX, max_length=255, description="User's email address")
    password: str = Field(..., min_length=8, max_length=128, description="Password (8-128 chars)")


class LoginRequest(BaseModel):
    email: str = Field(..., pattern=EMAIL_REGEX, max_length=255)
    password: str = Field(..., max_length=128)


class SwitchTenantRequest(BaseModel):
    tenant_id: str = Field(..., max_length=36)


class TenantBrief(BaseModel):
    id: str
    name: str
    slug: str
    status: str


class UserBrief(BaseModel):
    id: str
    email: str
    full_name: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserBrief
    tenant: TenantBrief
    role: TenantRole


class MembershipInfo(BaseModel):
    tenant: TenantBrief
    role: TenantRole
    joined_at: datetime


class UserProfileResponse(BaseModel):
    id: str
    email: str
    full_name: str
    is_active: bool
    created_at: datetime
    active_tenant: Optional[TenantBrief] = None
    active_role: Optional[TenantRole] = None
    memberships: List[MembershipInfo] = []


class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=100)
    email: Optional[str] = Field(None, pattern=EMAIL_REGEX, max_length=255)
    current_password: Optional[str] = Field(None, max_length=128)
    new_password: Optional[str] = Field(None, min_length=8, max_length=128)
