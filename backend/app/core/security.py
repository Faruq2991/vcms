"""
Security utilities: password hashing, JWTs, and the auth/RBAC/tenancy dependencies.

Tenancy rule (the one that matters most):
  Every tenant query MUST filter on `user.organisation_id` taken from the
  authenticated user, never from a request parameter. Endpoints get that user
  from `current_member` / `require_roles(...)`, which also reject users who
  have no organisation (the platform admin) — so a platform admin token can't
  read tenant data by accident.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.user import User, UserRole

settings = get_settings()

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto", bcrypt__rounds=12)
http_bearer = HTTPBearer(auto_error=False)

# Verified when the email is unknown, so "no such user" and "wrong password"
# take the same time and can't be told apart.
DUMMY_HASH = pwd_context.hash("not-a-real-password-timing-equaliser")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def _make_token(sub: int, token_type: str, expires: timedelta, extra: Optional[dict] = None) -> str:
    payload = {"sub": str(sub), "type": token_type, "exp": datetime.now(timezone.utc) + expires}
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


TOKEN_LIFETIME = {
    "access": timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    "refresh": timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    "two_factor": timedelta(minutes=5),  # password was right, code still needed; opens nothing else
}


def create_token(user: User, token_type: str) -> str:
    return _make_token(user.id, token_type, TOKEN_LIFETIME[token_type], {"ver": user.token_version})


def decode_token(token: str) -> dict:
    try:
        # Algorithm is pinned: a token claiming "alg: none" or another algorithm is rejected.
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def load_user_from_token(token: str, expected_type: str, db: Session) -> User:
    """Validate a token and return its user. Role is always read from the DB, not the token."""
    payload = decode_token(token)
    if payload.get("type") != expected_type:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
    try:
        user_id = int(payload["sub"])
    except (KeyError, ValueError, TypeError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    if payload.get("ver", 0) != user.token_version:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session ended, sign in again")
    if user.organisation is not None and not user.organisation.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation is suspended")
    return user


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(http_bearer),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return load_user_from_token(credentials.credentials, "access", db)


def ensure_account_ready(user: User) -> None:
    """Until these are done, a signed-in person can only reach the /auth endpoints that do them."""
    if user.must_verify_email:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Confirm your email address first")
    if user.must_set_up_two_factor:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Set up two-factor login first")


def current_member(user: User = Depends(get_current_user)) -> User:
    """Any user that belongs to an organisation (owner / manager / staff)."""
    if user.organisation_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organisation access")
    ensure_account_ready(user)
    return user


def ensure_writable(user: User) -> None:
    if user.organisation.is_read_only:
        what = "free trial" if user.organisation.status == "trial_ended" else "plan"
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Your {what} has ended, so records can be viewed but not changed. The owner can choose a plan under Billing.",
        )


def writes_need_live_plan(request: Request, user: User = Depends(current_member)) -> None:
    """
    Attach to a whole router. Reading always works; anything else needs a running
    trial or plan. Being router-wide, it also covers endpoints added later.
    """
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        ensure_writable(user)


def require_roles(*roles: UserRole):
    def dependency(user: User = Depends(current_member)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return user
    return dependency


require_owner = require_roles(UserRole.OWNER)
require_manager = require_roles(UserRole.OWNER, UserRole.MANAGER)


def require_platform_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.PLATFORM_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform admin only")
    ensure_account_ready(user)
    return user


def get_client_ip(request: Request) -> str:
    """nginx overwrites X-Forwarded-For with the real peer address, so this can't be spoofed by clients."""
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
