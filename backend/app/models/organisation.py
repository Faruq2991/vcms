"""
Organisation = the tenant. Every account belongs to exactly one.
An individual signing up gets an organisation with one seat; a company gets
several. Billing and seat limits attach here, never to a person.
Invites let an owner add people without ever handling their passwords.
"""
from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base
from app.models.user import UserRole


class Organisation(Base):
    __tablename__ = "organisations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    account_type = Column(String(20), nullable=False, default="company")  # individual | company
    plan = Column(String(50), nullable=False, default="trial")
    seat_limit = Column(Integer, nullable=False, default=5)
    is_active = Column(Boolean, nullable=False, default=True)
    trial_ends_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    users = relationship("User", back_populates="organisation")


class Invite(Base):
    __tablename__ = "invites"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    email = Column(String(255), nullable=False, index=True)
    role = Column(Enum(UserRole), nullable=False)
    # Only the SHA-256 of the token is stored; the token itself is shown once.
    token_hash = Column(String(64), nullable=False, unique=True, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    accepted_at = Column(DateTime(timezone=True))
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
