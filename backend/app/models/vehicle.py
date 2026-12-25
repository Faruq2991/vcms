"""
Vehicle / Shipment model — the core entity.
Tracks each vehicle from arrival at port through final delivery.
"""
import enum
from datetime import datetime

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class VehicleStatus(str, enum.Enum):
    ARRIVED = "arrived"           # At port, not yet cleared
    UNDER_INSPECTION = "under_inspection"
    CUSTOMS_HOLD = "customs_hold"
    CLEARED = "cleared"           # Customs cleared, awaiting release
    RELEASED = "released"         # Released to client
    DELIVERED = "delivered"       # Final state


class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (UniqueConstraint("organisation_id", "vin", name="uq_vehicle_org_vin"),)

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)

    # Core identifiers
    vin = Column(String(17), nullable=False, index=True)
    make = Column(String(100), nullable=False)
    model = Column(String(100), nullable=False)
    year = Column(Integer, nullable=False)
    color = Column(String(50))

    # Logistics
    port = Column(String(100), nullable=False)   # e.g. "PTML", "Five Star"
    terminal = Column(String(100))
    bl_number = Column(String(100), index=True)  # Bill of Lading number
    container_number = Column(String(50))
    arrival_date = Column(DateTime(timezone=True))
    expected_delivery = Column(DateTime(timezone=True))

    # Status
    status = Column(Enum(VehicleStatus), nullable=False, default=VehicleStatus.ARRIVED)

    # Client
    client_name = Column(String(255), nullable=False)
    client_phone = Column(String(30))
    client_email = Column(String(255))

    # Notes
    notes = Column(Text)

    # Timestamps
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    # Relationships
    documents = relationship("Document", back_populates="vehicle", cascade="all, delete-orphan")
    financials = relationship("Financials", back_populates="vehicle", uselist=False, cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="vehicle", lazy="dynamic")
