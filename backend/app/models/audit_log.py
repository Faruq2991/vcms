"""
Audit log — immutable record of every significant action.
Who did what to which record and when.
"""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True)

    action = Column(String(100), nullable=False)   # e.g. "shipment.status_changed"
    entity_type = Column(String(50))               # e.g. "shipment", "document", "payment"
    entity_id = Column(Integer)
    changes = Column(JSON)                         # {"field": {"from": old, "to": new}}
    ip_address = Column(String(45))                # IPv4 or IPv6

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User", back_populates="audit_logs")
    shipment = relationship("Shipment", back_populates="audit_logs")
