"""
Something holding a shipment up: what it is, who is handling it, and for how long.
A shipment can have several open at once.
"""
import enum

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from app.database import Base


class IssueType(str, enum.Enum):
    OFFICER_ASSIGNMENT = "officer_assignment"
    OFFICER_AVAILABILITY = "officer_availability"
    CUSTOMS_QUERY = "customs_query"
    DUTY_REASSESSMENT = "duty_reassessment"
    DOCUMENT_REJECTED = "document_rejected"
    OTHER = "other"


class Issue(Base):
    __tablename__ = "issues"

    id = Column(Integer, primary_key=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    type = Column(Enum(IssueType, native_enum=False, length=30, values_callable=lambda e: [t.value for t in e]), nullable=False)
    notes = Column(Text)
    handler_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    opened_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    opened_at = Column(DateTime(timezone=True), nullable=False)
    closed_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    closed_at = Column(DateTime(timezone=True))
    resolution = Column(Text)

    shipment = relationship("Shipment", back_populates="issues")
    handler = relationship("User", foreign_keys=[handler_id])
    opened_by = relationship("User", foreign_keys=[opened_by_id])
    closed_by = relationship("User", foreign_keys=[closed_by_id])
    documents = relationship("Document", back_populates="issue", order_by="Document.id")

    @property
    def handler_name(self):
        return self.handler.full_name if self.handler else None

    @property
    def opened_by_name(self):
        return self.opened_by.full_name if self.opened_by else None

    @property
    def closed_by_name(self):
        return self.closed_by.full_name if self.closed_by else None
