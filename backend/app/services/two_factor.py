"""
Two-factor login with an authenticator app (TOTP, RFC 6238) and recovery codes.

- The shared secret is encrypted in the database with a key derived from SECRET_KEY.
- A code can't be used twice, and five wrong codes lock the second step for 15 minutes.
- Recovery codes are stored as hashes and each works once.
"""
import base64
import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone

import pyotp
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.config import get_settings
from app.models.organisation import as_utc
from app.models.user import User

settings = get_settings()
MAX_FAILURES = 5
LOCK_MINUTES = 15
STEP = 30


def _box() -> Fernet:
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"vcms two-factor secret").derive(settings.SECRET_KEY.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def start_setup(user: User) -> tuple:
    """Create a new secret. It does nothing until a code from the app proves it was saved."""
    secret = pyotp.random_base32()
    user.totp_secret = _box().encrypt(secret.encode()).decode()
    user.totp_enabled_at = None
    return secret, pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name=settings.APP_NAME)


def new_recovery_codes(user: User) -> list:
    raw = [secrets.token_hex(5) for _ in range(10)]
    user.recovery_codes = [_hash(c) for c in raw]
    return [f"{c[:5]}-{c[5:]}" for c in raw]


def is_locked(user: User) -> bool:
    return bool(user.totp_locked_until and as_utc(user.totp_locked_until) > datetime.now(timezone.utc))


def _matches_app(user: User, code: str) -> bool:
    if not user.totp_secret or not (code.isascii() and code.isdigit() and len(code) == 6):
        return False
    try:
        totp = pyotp.TOTP(_box().decrypt(user.totp_secret.encode()).decode())
    except InvalidToken:  # SECRET_KEY was changed; recovery codes still work
        return False
    now = int(time.time()) // STEP
    for step in (now, now - 1, now + 1):  # allow for a phone clock that is slightly off
        if step > (user.totp_last_step or 0) and hmac.compare_digest(totp.at(step * STEP), code):
            user.totp_last_step = step
            return True
    return False


def check_code(user: User, code: str, allow_recovery: bool = True) -> bool:
    """
    Check a code and record the outcome on the user. The caller must hold a row
    lock on the user and commit whether or not this succeeds.
    """
    if is_locked(user):
        return False
    code = code.strip().replace(" ", "").replace("-", "").lower()
    ok = _matches_app(user, code)
    if not ok and allow_recovery and _hash(code) in (user.recovery_codes or []):
        user.recovery_codes = [h for h in user.recovery_codes if h != _hash(code)]
        ok = True
    if ok:
        user.totp_failures, user.totp_locked_until = 0, None
    else:
        user.totp_failures = (user.totp_failures or 0) + 1
        if user.totp_failures >= MAX_FAILURES:
            user.totp_failures = 0
            user.totp_locked_until = datetime.now(timezone.utc) + timedelta(minutes=LOCK_MINUTES)
    return ok


def turn_off(user: User) -> None:
    user.totp_secret = user.totp_enabled_at = user.totp_last_step = user.totp_locked_until = None
    user.totp_failures = 0
    user.recovery_codes = []
