from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models.user import UserRole


def check_password(v: str) -> str:
    if len(v) < 12:
        raise ValueError("Password must be at least 12 characters")
    if len(v.encode()) > 72:  # bcrypt ignores/rejects anything beyond 72 bytes
        raise ValueError("Password must be at most 72 bytes")
    return v


class SignupIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    password: str
    account_type: Literal["individual", "company"]
    organisation_name: Optional[str] = Field(default=None, max_length=255)

    _pw = field_validator("password")(check_password)

    @model_validator(mode="after")
    def company_needs_name(self):
        if self.account_type == "company" and not (self.organisation_name or "").strip():
            raise ValueError("Company name is required")
        return self


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class AcceptInviteIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    full_name: str = Field(min_length=1, max_length=255)
    password: str

    _pw = field_validator("password")(check_password)


class EmailIn(BaseModel):
    email: EmailStr


class LinkIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class PasswordReset(LinkIn):
    password: str

    _pw = field_validator("password")(check_password)


class ChangeEmailIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class TwoFactorLogin(BaseModel):
    challenge: str = Field(max_length=2000)
    code: str = Field(min_length=6, max_length=20)
    trust_device: bool = False


class PasswordIn(BaseModel):
    password: str = Field(max_length=200)


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)


class PasswordAndCode(PasswordIn, CodeIn):
    pass


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str

    _pw = field_validator("new_password")(check_password)


class OrganisationOut(BaseModel):
    """What members see about their own organisation."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    account_type: str
    status: str
    plan_name: str
    total_seats: int
    access_ends_at: Optional[datetime] = None
    is_read_only: bool = False


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime
    email_verified: bool
    two_factor_enabled: bool
    must_verify_email: bool
    must_set_up_two_factor: bool
    organisation: Optional[OrganisationOut] = None


class AssigneeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    role: UserRole


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class LoginOut(BaseModel):
    """Either the tokens, or a challenge to answer at /auth/login/two-factor."""
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    two_factor_challenge: Optional[str] = None
    can_trust_device: bool = False  # offer to skip the code here for 30 days


class TrustedDeviceOut(BaseModel):
    id: int
    label: str
    last_used_at: datetime
    expires_at: datetime
    this_device: bool


class TwoFactorSetupOut(BaseModel):
    secret: str
    uri: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None


class InviteCreate(BaseModel):
    email: EmailStr
    role: Literal["manager", "staff"]


class InviteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    role: UserRole
    expires_at: datetime
    created_at: datetime


class InviteCreated(InviteOut):
    token: Optional[str] = None  # shown once, and only when email is off; otherwise it is emailed


class MemberUpdate(BaseModel):
    role: Optional[Literal["manager", "staff"]] = None
    is_active: Optional[bool] = None
