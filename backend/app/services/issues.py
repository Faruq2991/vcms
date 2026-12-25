"""Rule: an issue is only ever handled by someone who can open its shipment."""
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.issue import Issue
from app.models.shipment import Shipment
from app.models.user import User, UserRole


def can_handle(user: Optional[User], shipment: Shipment) -> bool:
    return bool(user and user.is_active and user.organisation_id == shipment.organisation_id
                and (user.role != UserRole.STAFF or shipment.assigned_to_id == user.id))


def check_handler(db: Session, shipment: Shipment, user_id: int) -> None:
    if not can_handle(db.get(User, user_id), shipment):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="Choose the person this shipment is assigned to, a manager or the owner")


def refresh_handlers(db: Session, organisation_id: int) -> None:
    """After a job or a role changes hands, pass open issues to whoever has the shipment now."""
    db.flush()
    db.expire_all()
    for issue in db.query(Issue).filter(Issue.organisation_id == organisation_id, Issue.closed_at.is_(None), Issue.handler_id.isnot(None)):
        if not can_handle(issue.handler, issue.shipment):
            issue.handler_id = issue.shipment.assigned_to_id
