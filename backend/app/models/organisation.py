"""
Organisation = the tenant. Every account belongs to exactly one.
An individual signing up gets an organisation with one seat; a company gets
several. Billing and seat limits attach here, never to a person.
Invites let an owner add people without ever handling their passwords.
"""
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base
from app.models.user import UserRole


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


class Organisation(Base):
    __tablename__ = "organisations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    account_type = Column(String(20), nullable=False, default="company")  # individual | company
    plan_id = Column(Integer, ForeignKey("plans.id", ondelete="RESTRICT"), nullable=True, index=True)
    seat_limit = Column(Integer, nullable=False, default=5)  # seats while on trial (no plan yet)
    extra_seats = Column(Integer, nullable=False, default=0, server_default="0")  # granted on top of the plan
    is_active = Column(Boolean, nullable=False, default=True)
    trial_ends_at = Column(DateTime(timezone=True))
    paid_until = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    users = relationship("User", back_populates="organisation")
    plan = relationship("Plan")

    @property
    def total_seats(self) -> int:
        return (self.plan.seat_limit if self.plan else self.seat_limit) + (self.extra_seats or 0)

    @property
    def plan_name(self) -> str:
        return self.plan.name if self.plan else "Free trial"

    @property
    def status(self) -> str:
        """suspended | active | trial | overdue | trial_ended — always computed, never stored."""
        now = datetime.now(timezone.utc)
        if not self.is_active:
            return "suspended"
        if self.paid_until and as_utc(self.paid_until) > now:
            return "active"
        if self.trial_ends_at and as_utc(self.trial_ends_at) > now:
            return "trial"
        return "overdue" if self.paid_until else "trial_ended"

    @property
    def is_read_only(self) -> bool:
        """Time has run out: records can be viewed but not added or changed until a payment or extension."""
        return self.status in ("trial_ended", "overdue")

    @property
    def access_ends_at(self):
        """When the current paid period or trial runs out (whichever is later)."""
        dates = [as_utc(d) for d in (self.trial_ends_at, self.paid_until) if d]
        return max(dates) if dates else None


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
    sent_by_email = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
