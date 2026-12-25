"""
Shipment — the core record: one job for one client. It holds vehicles that came
on their own, containers (each with vehicles and/or other cargo), or both.
Documents, costs, payments and status all belong to the shipment.
"""
import enum

from sqlalchemy import Column, Date, DateTime, Enum, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class ShipmentStatus(str, enum.Enum):
    ARRIVED = "arrived"
    UNDER_INSPECTION = "under_inspection"
    CUSTOMS_HOLD = "customs_hold"
    CLEARED = "cleared"      # customs done, waiting for release
    RELEASED = "released"
    DELIVERED = "delivered"  # final


class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)

    port = Column(String(100), nullable=False)
    terminal = Column(String(100))
    bl_number = Column(String(100), index=True)  # bill of lading
    arrival_date = Column(Date)
    expected_delivery = Column(Date)

    status = Column(Enum(ShipmentStatus), nullable=False, default=ShipmentStatus.ARRIVED)
    status_changed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    client_name = Column(String(255), nullable=False)
    client_phone = Column(String(30))
    client_email = Column(String(255))
    notes = Column(Text)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    # vehicles = every car in the shipment, whether loose or inside a container
    vehicles = relationship("Vehicle", back_populates="shipment", cascade="all, delete-orphan", order_by="Vehicle.id")
    containers = relationship("Container", back_populates="shipment", cascade="all, delete-orphan", order_by="Container.id")
    documents = relationship("Document", back_populates="shipment", cascade="all, delete-orphan")
    financials = relationship("Financials", back_populates="shipment", uselist=False, cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="shipment", lazy="dynamic")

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
