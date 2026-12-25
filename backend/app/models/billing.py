"""
Plans, subscription payments and upgrade requests.

A Plan is a tier the platform sells. Organisations point at a plan, so changing
a plan's price or seats applies to everyone on it. Payments copy the plan name
and amount at the time, so history stays true when a plan changes later.
"""
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class Plan(Base):
    __tablename__ = "plans"

    id = Column(Integer, primary_key=True)
    name = Column(String(50), nullable=False, unique=True)
    description = Column(String(255), nullable=False, default="")
    price_ngn = Column(Numeric(12, 2), nullable=False)  # per month
    seat_limit = Column(Integer, nullable=False)
    features = Column(JSON, nullable=False, default=list)  # list of short strings
    is_published = Column(Boolean, nullable=False, default=False)  # visible to customers
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SubscriptionPayment(Base):
    """What an organisation paid US. Never edited; a mistake is voided, which keeps the row."""
    __tablename__ = "subscription_payments"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("plans.id", ondelete="RESTRICT"), nullable=False)
    plan_name = Column(String(50), nullable=False)
    months = Column(Integer, nullable=False)
    amount_ngn = Column(Numeric(12, 2), nullable=False)
    method = Column(String(50), nullable=False)
    reference = Column(String(255))
    paid_at = Column(DateTime(timezone=True), nullable=False)
    period_start = Column(DateTime(timezone=True), nullable=False)
    period_end = Column(DateTime(timezone=True), nullable=False)
    recorded_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    voided_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class UpgradeRequest(Base):
    """A customer asked to move to a plan. Closed when a payment is recorded or it is dismissed."""
    __tablename__ = "upgrade_requests"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("plans.id", ondelete="RESTRICT"), nullable=False)
    months = Column(Integer, nullable=False)
    note = Column(String(500))
    requested_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    status = Column(String(20), nullable=False, default="open", index=True)  # open | done | dismissed
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organisation = relationship("Organisation")
    plan = relationship("Plan")
    requested_by = relationship("User")


class PlatformSetting(Base):
    """Small key/value store for text the platform manager edits, e.g. how customers should pay."""
    __tablename__ = "platform_settings"

    key = Column(String(50), primary_key=True)
    value = Column(Text, nullable=False, default="")
