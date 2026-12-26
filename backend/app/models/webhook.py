"""
Webhook model — allows external systems to subscribe to events.
"""
import enum
from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, Integer, JSON, String
from sqlalchemy.sql import func

from app.database import Base


class WebhookEvent(str, enum.Enum):
    SHIPMENT_CREATED = "shipment.created"
    SHIPMENT_STAGE_CHANGED = "shipment.stage_changed"
    DOCUMENT_UPLOADED = "document.uploaded"
    PAYMENT_RECORDED = "payment.recorded"
    SHIPMENT_PAAR_CHANGED = "shipment.paar_changed"
    SHIPMENT_PICKED_UP = "shipment.picked_up"


class Webhook(Base):
    __tablename__ = "webhooks"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    url = Column(String(500), nullable=False)
    secret = Column(String(255), nullable=False)   # HMAC secret for signature verification
    events = Column(JSON, nullable=False)           # List of WebhookEvent values
    is_active = Column(Boolean, default=True, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
