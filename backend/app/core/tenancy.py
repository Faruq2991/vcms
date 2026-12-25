"""
The one place records are looked up on someone's behalf. A record they may not
see is reported as 404 (not 403), so its existence isn't revealed.

Two walls:
1. Nobody sees another organisation's records.
2. STAFF see only the shipments assigned to them, and so only those shipments'
   documents, costs and history. Owners and managers see everything.
"""
from fastapi import HTTPException, status
from sqlalchemy import and_
from sqlalchemy.orm import Session

from app.models.shipment import Shipment
from app.models.user import User, UserRole


def visible_shipments(user: User):
    """Condition for every query that lists or counts shipments."""
    own = Shipment.organisation_id == user.organisation_id
    return and_(own, Shipment.assigned_to_id == user.id) if user.role == UserRole.STAFF else own


def get_owned(db: Session, model, obj_id: int, user: User, label: str = "Record"):
    allowed = visible_shipments(user) if model is Shipment else model.organisation_id == user.organisation_id
    obj = db.query(model).filter(model.id == obj_id, allowed).first()
    if obj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found")
    return obj
