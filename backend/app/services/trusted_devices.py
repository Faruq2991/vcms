"""
"Don't ask for a code on this device for 30 days."

- It only ever skips the code. The password is always needed.
- The browser holds a random secret in a cookie that page scripts can't read. The database holds its hash.
- 30 days counts from when the code was entered, and using the device doesn't extend it.
- The platform manager can't use it: that account always needs a code.
"""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Request, Response
from sqlalchemy.orm import Query, Session

from app.config import get_settings
from app.models.trusted_device import TrustedDevice
from app.models.user import User, UserRole

settings = get_settings()
LIFETIME = timedelta(days=30)
COOKIE_PATH = "/api/auth"


def allowed(user: User) -> bool:
    return user.two_factor_enabled and user.role != UserRole.PLATFORM_ADMIN


def _cookie(user: User) -> str:
    return f"vcms_device_{user.id}"  # one per person, for browsers that two people share


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _label(user_agent: str) -> str:
    """A rough name so the person can recognise the device. Never used to decide anything."""
    def first(options, fallback):
        return next((name for mark, name in options if mark in user_agent), fallback)
    browser = first([("Edg", "Edge"), ("OPR/", "Opera"), ("SamsungBrowser", "Samsung Internet"), ("Firefox", "Firefox"),
                     ("FxiOS", "Firefox"), ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari", "Safari")], "A browser")
    system = first([("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"),
                    ("Mac OS X", "Mac"), ("Linux", "Linux")], "an unknown device")
    return f"{browser} on {system}"


def live(db: Session, user: User) -> Query:
    return db.query(TrustedDevice).filter(
        TrustedDevice.user_id == user.id,
        TrustedDevice.token_version == user.token_version,
        TrustedDevice.expires_at > datetime.now(timezone.utc),
    )


def current(db: Session, user: User, request: Request) -> Optional[TrustedDevice]:
    """The live record for this browser, if this person trusted it."""
    token = request.cookies.get(_cookie(user))
    if not token or not allowed(user):
        return None
    return live(db, user).filter(TrustedDevice.token_hash == _hash(token)).first()


def trust(db: Session, user: User, request: Request, response: Response) -> TrustedDevice:
    """Call only straight after a correct code from the authenticator app."""
    now = datetime.now(timezone.utc)
    # Clear this browser's earlier record, and any that ran out or were cancelled.
    old = _hash(request.cookies.get(_cookie(user), ""))
    db.query(TrustedDevice).filter(TrustedDevice.user_id == user.id).filter(
        (TrustedDevice.token_hash == old) | (TrustedDevice.expires_at <= now) | (TrustedDevice.token_version != user.token_version)
    ).delete(synchronize_session=False)
    token = secrets.token_urlsafe(32)
    device = TrustedDevice(
        user_id=user.id, token_hash=_hash(token), token_version=user.token_version,
        label=_label(request.headers.get("User-Agent", "")), created_at=now, last_used_at=now, expires_at=now + LIFETIME,
    )
    db.add(device)
    response.set_cookie(
        _cookie(user), token, max_age=int(LIFETIME.total_seconds()), path=COOKIE_PATH,
        httponly=True, samesite="strict", secure=settings.APP_URL.startswith("https://"),
    )
    return device


def forget_cookie(user: User, response: Response) -> None:
    response.delete_cookie(_cookie(user), path=COOKIE_PATH, httponly=True, samesite="strict", secure=settings.APP_URL.startswith("https://"))
