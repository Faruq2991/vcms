"""
The one place tenant-scoped lookups happen. A record that belongs to another
organisation is reported as 404 (not 403) so its existence isn't revealed.
"""
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.user import User


def get_owned(db: Session, model, obj_id: int, user: User, label: str = "Record"):
    obj = db.query(model).filter(
        model.id == obj_id, model.organisation_id == user.organisation_id
    ).first()
    if obj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found")
    return obj
