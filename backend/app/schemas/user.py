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


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str

    _pw = field_validator("new_password")(check_password)


class OrganisationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    account_type: str
    plan: str
    seat_limit: int
    is_active: bool
    trial_ends_at: Optional[datetime] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime
    organisation: Optional[OrganisationOut] = None


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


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
    token: str  # shown exactly once


class MemberUpdate(BaseModel):
    role: Optional[Literal["manager", "staff"]] = None
    is_active: Optional[bool] = None


class OrganisationAdminUpdate(BaseModel):
    is_active: Optional[bool] = None
    seat_limit: Optional[int] = Field(default=None, ge=1, le=1000)
    plan: Optional[str] = Field(default=None, max_length=50)
