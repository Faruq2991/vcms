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
from app.core.dates import nigerian_day, today
from app.database import Base
from app.models.document import DocumentType
from app.models.organisation import as_utc


class ShipmentStage(str, enum.Enum):
    """Where the cargo is, in working order."""
    IN_TRANSIT = "in_transit"  # on its way; arrival_date is the expected day
    ARRIVED = "arrived"  # from here on arrival_date is the day it landed
    DUTY_PAID = "duty_paid"
    EXAMINATION = "examination"
    RELEASED = "released"
    PICKED_UP = "picked_up"  # final


class PaarStatus(str, enum.Enum):
    """Containers only. It runs beside the stages: the PAAR can come through before or after the ship does."""
    NOT_APPLIED = "not_applied"
    APPLIED = "applied"
    APPROVED = "approved"


def _by_value(kind) -> Enum:
    return Enum(kind, native_enum=False, length=20, values_callable=lambda e: [s.value for s in e])


STAGES = list(ShipmentStage)
PAAR_STEPS = list(PaarStatus)


def needs_paar(stage: ShipmentStage) -> bool:
    """A container's PAAR must be approved before duty is paid, so also at every stage after that. No exceptions."""
    return STAGES.index(stage) >= STAGES.index(ShipmentStage.DUTY_PAID)


# Papers a shipment should have, from which stage on. An assumption until checked with
# working agents: change it here and every screen follows. The PAAR itself is due once approved.
EXPECTED_DOCUMENTS = [
    # (document, from this stage, only when there is a container)
    (DocumentType.BILL_OF_LADING, ShipmentStage.IN_TRANSIT, False),
    (DocumentType.FORM_M, ShipmentStage.IN_TRANSIT, True),
    (DocumentType.COMMERCIAL_INVOICE, ShipmentStage.IN_TRANSIT, True),
    (DocumentType.DUTY_RECEIPT, ShipmentStage.DUTY_PAID, False),
    (DocumentType.RELEASE_ORDER, ShipmentStage.RELEASED, False),
]
DEMURRAGE_WARNING_DAYS = 3


def stuck_cutoff() -> datetime:
    return datetime.now(timezone.utc) - timedelta(hours=get_settings().STUCK_AFTER_HOURS)


class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)

    port = Column(String(100), nullable=False)
    terminal = Column(String(100))
    bl_number = Column(String(100), index=True)  # bill of lading
    arrival_date = Column(Date)  # expected while in transit, actual afterwards
    expected_delivery = Column(Date)

    # Containers only; empty for vehicles that came on their own
    paar_status = Column(_by_value(PaarStatus))
    paar_changed_at = Column(DateTime(timezone=True))
    paar_number = Column(String(50))

    stage = Column(_by_value(ShipmentStage), nullable=False, default=ShipmentStage.IN_TRANSIT, index=True)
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
    issues = relationship("Issue", back_populates="shipment", cascade="all, delete-orphan", order_by="Issue.id")
    history = relationship("StageChange", back_populates="shipment", cascade="all, delete-orphan", order_by="StageChange.changed_at.desc(), StageChange.id.desc()")
    documents = relationship("Document", back_populates="shipment", cascade="all, delete-orphan")
    financials = relationship("Financials", back_populates="shipment", uselist=False, cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="shipment", lazy="dynamic")

    @property
    def stuck_on(self) -> list:
        """
        What isn't moving:
        - stage: landed, and too long in one stage
        - late: still in transit after the day it was expected
        - paar: applied for too long ago without an approval
        """
        if self.stage == ShipmentStage.PICKED_UP:
            return []
        cutoff, found = stuck_cutoff(), []
        if self.stage == ShipmentStage.IN_TRANSIT:
            if self.arrival_date and self.arrival_date < today():
                found.append("late")
        elif as_utc(self.stage_changed_at) <= cutoff:
            found.append("stage")
        if self.paar_status == PaarStatus.APPLIED and self.paar_changed_at and as_utc(self.paar_changed_at) <= cutoff:
            found.append("paar")
        return found

    @property
    def is_stuck(self) -> bool:
        return bool(self.stuck_on)

    @staticmethod
    def stuck_filter():
        """The same rule as stuck_on, for database queries."""
        cutoff = stuck_cutoff()
        return and_(Shipment.stage != ShipmentStage.PICKED_UP, or_(
            and_(Shipment.stage != ShipmentStage.IN_TRANSIT, Shipment.stage_changed_at <= cutoff),
            and_(Shipment.stage == ShipmentStage.IN_TRANSIT, Shipment.arrival_date < today()),
            and_(Shipment.paar_status == PaarStatus.APPLIED, Shipment.paar_changed_at <= cutoff),
        ))

    @property
    def open_issues(self) -> list:
        return [i for i in self.issues if i.closed_at is None]

    @property
    def days_left(self):
        """Free days left on the container closest to running out. Negative means days over."""
        return min((c.days_left for c in self.containers if c.days_left is not None), default=None)

    @property
    def demurrage(self):
        """over | soon | ok, or None when no clock is running"""
        left = self.days_left
        if left is None or self.stage == ShipmentStage.PICKED_UP:
            return None
        return "over" if left < 0 else "soon" if left <= DEMURRAGE_WARNING_DAYS else "ok"

    @property
    def missing_documents(self) -> list:
        if self.stage == ShipmentStage.PICKED_UP:
            return []
        have = {d.doc_type for d in self.documents}
        at = STAGES.index(self.stage)
        missing = [doc for doc, since, container_only in EXPECTED_DOCUMENTS
                   if doc not in have and at >= STAGES.index(since) and (self.containers or not container_only)]
        if self.paar_status == PaarStatus.APPROVED and DocumentType.PAAR not in have:
            missing.append(DocumentType.PAAR)
        return missing

    @property
    def needs_attention(self) -> bool:
        return self.is_stuck or bool(self.open_issues) or self.demurrage in ("over", "soon")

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
    """
    Every move, by whom, when, and why when it went back. Never edited.
    from_stage and to_stage hold a stage, or "paar_" and a PAAR status for moves on that track.
    """
    __tablename__ = "stage_history"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    from_stage = Column(String(20))
    to_stage = Column(String(20), nullable=False)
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
    # Demurrage clock. Terms differ, so people enter their own.
    free_days = Column(Integer)
    free_days_start = Column(Date)  # counts as the first free day

    shipment = relationship("Shipment", back_populates="containers")
    vehicles = relationship("Vehicle", back_populates="container", order_by="Vehicle.id")

    @property
    def last_free_day(self):
        if self.free_days is None or self.free_days_start is None:
            return None
        return self.free_days_start + timedelta(days=self.free_days - 1)

    @property
    def days_left(self):
        """0 on the last free day, negative once over. The clock stops at pickup."""
        if self.last_free_day is None:
            return None
        done = self.shipment.stage == ShipmentStage.PICKED_UP
        return (self.last_free_day - (nigerian_day(as_utc(self.shipment.stage_changed_at)) if done else today())).days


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
