"""Create and redeem the one-time links used for email confirmation and password reset."""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.models.email_token import EmailToken
from app.models.organisation import as_utc
from app.models.user import User

LIFETIME = {"verify": timedelta(hours=24), "reset": timedelta(hours=1)}
MAX_PER_HOUR = 5  # per account and purpose, so nobody can flood an inbox


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_token(db: Session, user: User, purpose: str) -> Optional[str]:
    """A new link replaces earlier unused ones. Returns None when too many were asked for."""
    now = datetime.now(timezone.utc)
    mine = db.query(EmailToken).filter(EmailToken.user_id == user.id, EmailToken.purpose == purpose)
    if mine.filter(EmailToken.created_at > now - timedelta(hours=1)).count() >= MAX_PER_HOUR:
        return None
    mine.filter(EmailToken.used_at.is_(None)).update({"used_at": now})
    token = secrets.token_urlsafe(32)
    db.add(EmailToken(user_id=user.id, purpose=purpose, token_hash=_hash(token), created_at=now, expires_at=now + LIFETIME[purpose]))
    return token


def redeem_token(db: Session, token: str, purpose: str) -> Optional[User]:
    """Use up a link and return its user, or None if it is wrong, used or expired."""
    now = datetime.now(timezone.utc)
    row = db.query(EmailToken).filter(
        EmailToken.token_hash == _hash(token), EmailToken.purpose == purpose).with_for_update().first()
    if row is None or row.used_at is not None or as_utc(row.expires_at) < now:
        return None
    row.used_at = now
    user = db.get(User, row.user_id)
    return user if user and user.is_active else None
