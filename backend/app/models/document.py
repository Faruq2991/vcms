"""
Document model — stores metadata for uploaded files.
Actual file bytes live on disk (or S3), not in the DB.
"""
import enum
from datetime import datetime

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class DocumentType(str, enum.Enum):
    BILL_OF_LADING = "bill_of_lading"
    FORM_M = "form_m"
    COMMERCIAL_INVOICE = "commercial_invoice"
    PAAR = "paar"
    CUSTOMS_FORM = "customs_form"
    INSPECTION_REPORT = "inspection_report"
    DUTY_RECEIPT = "duty_receipt"
    RELEASE_ORDER = "release_order"
    CLIENT_ID = "client_id"
    POWER_OF_ATTORNEY = "power_of_attorney"
    OTHER = "other"


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    shipment_id = Column(Integer, ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)

    issue_id = Column(Integer, ForeignKey("issues.id", ondelete="SET NULL"), index=True)  # when it was added for an issue

    doc_type = Column(Enum(DocumentType), nullable=False)
    filename = Column(String(255), nullable=False)       # Original filename
    stored_filename = Column(String(255), nullable=False) # UUID filename on disk / S3
    file_path = Column(String(500), nullable=False)       # Full path / S3 key
    mime_type = Column(String(100))
    file_size_bytes = Column(Integer)
    notes = Column(Text)

    uploaded_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    shipment = relationship("Shipment", back_populates="documents")
    issue = relationship("Issue", back_populates="documents")
    uploaded_by = relationship("User")
