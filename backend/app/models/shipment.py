"""
Shipment — the core record: one job for one client. It holds vehicles that came
on their own, containers (each with vehicles and/or other cargo), or both.
Documents, costs, payments and the stage all belong to the shipment.
"""
import enum
from datetime import datetime, timedelta, timezone

from sqlalchemy import Column, Date, DateTime, Enum, ForeignKey, Integer, String, Text, UniqueConstraint, and_, or_
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.config import get_settings
from app.database import Base
from app.models.organisation import as_utc


class ShipmentStage(str, enum.Enum):
    """In working order. The two PAAR stages exist only for shipments with a container."""
    PAAR_APPLIED = "paar_applied"
    PAAR_APPROVED = "paar_approved"
    ARRIVED = "arrived"
    DUTY_PAID = "duty_paid"
    EXAMINATION = "examination"
    RELEASED = "released"
    PICKED_UP = "picked_up"  # final


STAGES = list(ShipmentStage)
PAAR_STAGES = (ShipmentStage.PAAR_APPLIED, ShipmentStage.PAAR_APPROVED)
STAGE_COLUMN = Enum(ShipmentStage, native_enum=False, length=20, values_callable=lambda e: [s.value for s in e])


def stuck_cutoff() -> datetime:
    return datetime.now(timezone.utc) - timedelta(hours=get_settings().STUCK_AFTER_HOURS)


class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)

    port = Column(String(100), nullable=False)
    terminal = Column(String(100))
    bl_number = Column(String(100), index=True)  # bill of lading
    arrival_date = Column(Date)
    expected_delivery = Column(Date)

    paar_number = Column(String(50))  # containers only

    stage = Column(STAGE_COLUMN, nullable=False, default=ShipmentStage.ARRIVED, index=True)
    stage_changed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    # Who is working on it. Staff see only the shipments assigned to them.
    assigned_to_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), index=True)

    client_name = Column(String(255), nullable=False)
    client_phone = Column(String(30))
    client_email = Column(String(255))
    notes = Column(Text)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    # vehicles = every car in the shipment, whether loose or inside a container
    vehicles = relationship("Vehicle", back_populates="shipment", cascade="all, delete-orphan", order_by="Vehicle.id")
    containers = relationship("Container", back_populates="shipment", cascade="all, delete-orphan", order_by="Container.id")
    assigned_to = relationship("User")
    history = relationship("StageChange", back_populates="shipment", cascade="all, delete-orphan", order_by="StageChange.id.desc()")
    documents = relationship("Document", back_populates="shipment", cascade="all, delete-orphan")
    financials = relationship("Financials", back_populates="shipment", uselist=False, cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="shipment", lazy="dynamic")

    @property
    def is_stuck(self) -> bool:
        """
        Too long in one stage. Two things are not "stuck": a finished shipment, and
        a container whose PAAR is approved while its ship hasn't arrived yet.
        """
        cutoff = stuck_cutoff()
        if self.stage == ShipmentStage.PICKED_UP or as_utc(self.stage_changed_at) > cutoff:
            return False
        waiting_for_ship = self.stage == ShipmentStage.PAAR_APPROVED and self.arrival_date and self.arrival_date > cutoff.date()
        return not waiting_for_ship

    @staticmethod
    def stuck_filter():
        """The same rule as is_stuck, for database queries."""
        cutoff = stuck_cutoff()
        return and_(
            Shipment.stage != ShipmentStage.PICKED_UP, Shipment.stage_changed_at <= cutoff,
            or_(Shipment.stage != ShipmentStage.PAAR_APPROVED, Shipment.arrival_date.is_(None), Shipment.arrival_date <= cutoff.date()),
        )

    @property
    def assigned_to_name(self):
        return self.assigned_to.full_name if self.assigned_to else None

    @property
    def loose_vehicles(self) -> list:
        return [v for v in self.vehicles if v.container is None]

    @property
    def title(self) -> str:
        """Short name for lists and headings: the car, the container, or a count."""
        loose, boxes = self.loose_vehicles, self.containers
        parts = []
        if len(boxes) == 1:
            parts.append(f"Container {boxes[0].number}")
        elif boxes:
            parts.append(f"{len(boxes)} containers")
        if len(loose) == 1:
            parts.append(loose[0].name)
        elif loose:
            parts.append(f"{len(loose)} vehicles")
        return " and ".join(parts)

    @property
    def contents(self) -> str:
        """One line describing what is inside."""
        if not self.containers and len(self.vehicles) == 1:
            return self.vehicles[0].vin
        parts = [v.name for v in self.vehicles] + [c.cargo_description for c in self.containers if c.cargo_description]
        return ", ".join(parts)


class StageChange(Base):
    """Every move between stages: who, when, from, to, and why when it went back. Never edited."""
    __tablename__ = "stage_history"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    from_stage = Column(STAGE_COLUMN)
    to_stage = Column(STAGE_COLUMN, nullable=False)
    reason = Column(String(500))
    changed_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    changed_at = Column(DateTime(timezone=True), nullable=False)

    shipment = relationship("Shipment", back_populates="history")
    changed_by = relationship("User")

    @property
    def by(self):
        return self.changed_by.full_name if self.changed_by else None


class Container(Base):
    __tablename__ = "containers"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    number = Column(String(50), nullable=False, index=True)
    size = Column(String(10))
    cargo_description = Column(Text)  # anything in it that isn't a vehicle

    shipment = relationship("Shipment", back_populates="containers")
    vehicles = relationship("Vehicle", back_populates="container", order_by="Vehicle.id")


class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (UniqueConstraint("organisation_id", "vin", name="uq_vehicle_org_vin"),)

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    container_id = Column(Integer, ForeignKey("containers.id", ondelete="CASCADE"), nullable=True, index=True)
    vin = Column(String(17), nullable=False, index=True)
    make = Column(String(100), nullable=False)
    model = Column(String(100), nullable=False)
    year = Column(Integer, nullable=False)
    color = Column(String(50))

    shipment = relationship("Shipment", back_populates="vehicles")
    container = relationship("Container", back_populates="vehicles")

    @property
    def name(self) -> str:
        return f"{self.year} {self.make} {self.model}"
