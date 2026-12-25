"""
User model. Roles:
- PLATFORM_ADMIN: the operator of the whole service. Has NO organisation and
  therefore sees no tenant data through the normal endpoints.
- OWNER:   pays, manages the team and webhooks (one per organisation).
- MANAGER: runs shipments, edits costs, records payments, deletes records.
- STAFF:   creates/updates vehicles and uploads documents.
Passwords are stored only as bcrypt hashes.
"""
import enum

from sqlalchemy import JSON, BigInteger, Boolean, Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.config import get_settings
from app.database import Base


class UserRole(str, enum.Enum):
    PLATFORM_ADMIN = "platform_admin"
    OWNER = "owner"
    MANAGER = "manager"
    STAFF = "staff"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)  # always stored lowercase
    full_name = Column(String(255), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.STAFF)
    is_active = Column(Boolean, default=True, nullable=False)
    last_active_at = Column(DateTime(timezone=True))  # sign-in or session renewal (about hourly while in use)

    email_verified_at = Column(DateTime(timezone=True))
    # Part of every login token. Raising it signs the person out everywhere.
    token_version = Column(Integer, nullable=False, default=0, server_default="0")
    totp_secret = Column(String(255))  # encrypted
    totp_enabled_at = Column(DateTime(timezone=True))
    totp_last_step = Column(BigInteger)
    totp_failures = Column(Integer, nullable=False, default=0, server_default="0")
    totp_locked_until = Column(DateTime(timezone=True))
    recovery_codes = Column(JSON)  # hashes

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    organisation = relationship("Organisation", back_populates="users")
    audit_logs = relationship("AuditLog", back_populates="user", lazy="dynamic")

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None

    @property
    def two_factor_enabled(self) -> bool:
        return self.totp_enabled_at is not None

    @property
    def must_verify_email(self) -> bool:
        """The platform admin is set up from the server's own settings, so is exempt."""
        return get_settings().email_enabled and not self.email_verified and self.role != UserRole.PLATFORM_ADMIN

    @property
    def must_set_up_two_factor(self) -> bool:
        return (get_settings().REQUIRE_TWO_FACTOR and not self.two_factor_enabled
                and self.role in (UserRole.OWNER, UserRole.PLATFORM_ADMIN))
