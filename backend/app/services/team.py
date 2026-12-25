"""Seat accounting: active users + unexpired pending invites count against the plan."""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.organisation import Invite
from app.models.user import User


def seats_used(db: Session, organisation_id: int) -> int:
    users = db.query(User).filter(User.organisation_id == organisation_id, User.is_active.is_(True)).count()
    pending = db.query(Invite).filter(
        Invite.organisation_id == organisation_id,
        Invite.accepted_at.is_(None),
        Invite.expires_at > datetime.now(timezone.utc),
    ).count()
    return users + pending
