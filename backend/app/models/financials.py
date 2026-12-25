"""
Financials model — one record per shipment.
Tracks all costs and payments. Immutable payment history via PaymentRecord.
"""
from decimal import Decimal
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class Financials(Base):
    __tablename__ = "financials"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, unique=True)

    # Costs (what we charge the client)
    customs_duty = Column(Numeric(12, 2), default=0)
    clearing_fee = Column(Numeric(12, 2), default=0)
    port_charges = Column(Numeric(12, 2), default=0)
    transport_fee = Column(Numeric(12, 2), default=0)
    other_charges = Column(Numeric(12, 2), default=0)
    # total_cost is computed: customs_duty + clearing_fee + port_charges + transport_fee + other_charges
    # amount_paid is sum of PaymentRecord.amount
    # balance = total_cost - amount_paid  (also computed)

    currency = Column(String(3), default="NGN")
    notes = Column(Text)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    # Relationships
    shipment = relationship("Shipment", back_populates="financials")
    payments = relationship("PaymentRecord", back_populates="financials", cascade="all, delete-orphan", order_by="PaymentRecord.paid_at")


class PaymentRecord(Base):
    """
    Immutable log of individual payments.
    Records are never deleted or edited. A mistake is voided, which keeps the row.
    This provides an audit trail for all money movements.
    """
    __tablename__ = "payment_records"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    financials_id = Column(Integer, ForeignKey("financials.id", ondelete="CASCADE"), nullable=False)

    amount = Column(Numeric(12, 2), nullable=False)
    currency = Column(String(3), default="NGN")
    payment_method = Column(String(50))   # e.g. "bank_transfer", "cash", "cheque"
    reference = Column(String(255))       # Bank reference or receipt number
    notes = Column(Text)

    recorded_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    paid_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    voided_at = Column(DateTime(timezone=True))  # recorded by mistake: kept, but no longer counted
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    financials = relationship("Financials", back_populates="payments")
    recorded_by = relationship("User")
