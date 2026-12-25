"""
Auth: signup (individual or company), login, refresh, invite acceptance, me, change password.

Every signup creates an Organisation and makes the new user its OWNER.
An individual is simply an organisation with one seat.
"""
import hashlib
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.limiter import limiter
from app.core.security import (
    DUMMY_HASH, create_access_token, create_refresh_token, current_member, get_client_ip,
    get_current_user, hash_password, load_user_from_token, verify_password,
)
from app.database import get_db
from app.models.organisation import Invite, Organisation
from app.models.user import User, UserRole
from app.schemas.user import AcceptInviteIn, LoginIn, PasswordChange, SignupIn, TokenOut, UserOut
from app.services.audit_service import log_action
from app.services.team import seats_used

router = APIRouter(prefix="/auth", tags=["auth"])

TRIAL_DAYS = 30
INDIVIDUAL_SEATS = 1
COMPANY_SEATS = 5


def _tokens(user: User) -> TokenOut:
    return TokenOut(
        access_token=create_access_token(user.id, user.role.value),
        refresh_token=create_refresh_token(user.id),
    )


def aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/signup", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/hour")
def signup(request: Request, payload: SignupIn, db: Session = Depends(get_db)):
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    individual = payload.account_type == "individual"
    org = Organisation(
        name=payload.full_name.strip() if individual else payload.organisation_name.strip(),
        account_type=payload.account_type,
        plan="trial",
        seat_limit=INDIVIDUAL_SEATS if individual else COMPANY_SEATS,
        trial_ends_at=datetime.now(timezone.utc) + timedelta(days=TRIAL_DAYS),
    )
    db.add(org)
    db.flush()
    user = User(
        organisation_id=org.id, email=email, full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password), role=UserRole.OWNER,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:  # two signups with the same email at once
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    log_action(db, "auth.signup", "organisation", entity_id=org.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    return _tokens(user)


@router.post("/login", response_model=TokenOut)
@limiter.limit("20/minute")
def login(request: Request, payload: LoginIn, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    # Always run one bcrypt verification so timing doesn't reveal whether the email exists.
    ok = verify_password(payload.password, user.hashed_password if user else DUMMY_HASH)
    if not user or not ok:
        log_action(db, "auth.login_failed", "user", ip_address=get_client_ip(request))
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active or (user.organisation is not None and not user.organisation.is_active):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")

    log_action(db, "auth.login", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    return _tokens(user)


@router.post("/refresh", response_model=TokenOut)
@limiter.limit("60/minute")
def refresh(request: Request, db: Session = Depends(get_db)):
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bearer token required")
    user = load_user_from_token(header[7:], "refresh", db)
    return _tokens(user)


@router.post("/accept-invite", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/hour")
def accept_invite(request: Request, payload: AcceptInviteIn, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    invite = db.query(Invite).filter(Invite.token_hash == token_hash).first()
    generic = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invite is invalid or has expired")
    if invite is None or invite.accepted_at is not None or aware(invite.expires_at) < datetime.now(timezone.utc):
        raise generic

    org = db.get(Organisation, invite.organisation_id)
    if org is None or not org.is_active:
        raise generic
    if db.query(User).filter(User.email == invite.email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    # This invite itself holds a seat, so only reject if other users+invites already fill the plan.
    if seats_used(db, org.id) - 1 >= org.seat_limit:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="Seat limit reached for this organisation")

    user = User(
        organisation_id=org.id, email=invite.email, full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password), role=invite.role,
    )
    db.add(user)
    invite.accepted_at = datetime.now(timezone.utc)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    log_action(db, "auth.invite_accepted", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    return _tokens(user)


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour")
def change_password(
    request: Request,
    payload: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    current_user.hashed_password = hash_password(payload.new_password)
    log_action(db, "auth.password_changed", "user", entity_id=current_user.id,
               user=current_user, ip_address=get_client_ip(request))
    db.commit()
