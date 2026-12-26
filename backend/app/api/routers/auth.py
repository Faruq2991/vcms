"""
Auth: signup, login (with two-factor), refresh, invites, email confirmation,
password reset and change, and two-factor setup.

Every signup creates an Organisation and makes the new user its OWNER.
An individual is simply an organisation with one seat.
"""
import hashlib
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.limiter import limiter
from app.config import get_settings
from app.core.security import (
    DUMMY_HASH, create_token, get_client_ip, get_current_user, hash_password, load_user_from_token, verify_password,
)
from app.database import get_db
from app.models.organisation import Invite, Organisation, as_utc
from app.models.trusted_device import TrustedDevice
from app.models.user import User, UserRole
from app.schemas.user import (
    AcceptInviteIn, ChangeEmailIn, CodeIn, EmailIn, LinkIn, LoginIn, LoginOut, PasswordAndCode, PasswordChange,
    PasswordIn, PasswordReset, RecoveryCodesOut, SignupIn, TokenOut, TrustedDeviceOut, TwoFactorLogin, TwoFactorSetupOut, UserOut,
)
from app.services import trusted_devices, two_factor
from app.services.audit_service import log_action
from app.services.email_service import notice_message, reset_message, send_email, verify_message
from app.services.email_tokens import create_token as create_link, redeem_token
from app.services.team import seats_used

router = APIRouter(prefix="/auth", tags=["auth"])
settings = get_settings()

TRIAL_DAYS = 30
INDIVIDUAL_SEATS = 1
COMPANY_SEATS = 5


def _tokens(db: Session, user: User) -> TokenOut:
    user.last_active_at = datetime.now(timezone.utc)
    db.commit()
    return TokenOut(
        access_token=create_token(user, "access"),
        refresh_token=create_token(user, "refresh"),
    )


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


def _send_verification(db: Session, user: User, background: BackgroundTasks) -> bool:
    link = create_link(db, user, "verify")
    db.commit()
    if link:
        background.add_task(send_email, user.email, *verify_message(user.full_name, f"{settings.APP_URL}/verify-email?token={link}"))
    return bool(link)


def _notify(background: BackgroundTasks, user: User, what: str) -> None:
    background.add_task(send_email, user.email, *notice_message(user.full_name, what))


def _lock_user(db: Session, user_id: int) -> User:
    """Reload the user and hold the row, so parallel guesses are counted one after another."""
    return db.query(User).filter(User.id == user_id).populate_existing().with_for_update().one()


def _require_code(db: Session, user: User, code: str, failure_status: int, allow_recovery: bool = True) -> User:
    user = _lock_user(db, user.id)
    if two_factor.is_locked(user):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many wrong codes. Wait 15 minutes and try again.")
    ok = two_factor.check_code(user, code, allow_recovery)
    if not ok:
        db.commit()  # keep the failure count
        raise HTTPException(status_code=failure_status, detail="That code isn't right. Check your authenticator app and try again.")
    return user


@router.post("/signup", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/hour")
def signup(request: Request, payload: SignupIn, background: BackgroundTasks, db: Session = Depends(get_db)):
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    individual = payload.account_type == "individual"
    org = Organisation(
        name=payload.full_name.strip() if individual else payload.organisation_name.strip(),
        account_type=payload.account_type,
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
    _send_verification(db, user, background)
    return _tokens(db, user)


@router.post("/login", response_model=LoginOut)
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

    if user.two_factor_enabled:
        device = trusted_devices.current(db, user, request)
        if device is None:
            return LoginOut(two_factor_challenge=create_token(user, "two_factor"), can_trust_device=trusted_devices.allowed(user))
        device.last_used_at = datetime.now(timezone.utc)
        return _signed_in(db, user, request, {"code_skipped_on": device.label})
    return _signed_in(db, user, request)


def _signed_in(db: Session, user: User, request: Request, details: dict | None = None) -> LoginOut:
    log_action(db, "auth.login", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request), changes=details)
    db.commit()
    return LoginOut(**_tokens(db, user).model_dump())


@router.post("/login/two-factor", response_model=LoginOut)
@limiter.limit("20/minute")
def login_two_factor(request: Request, response: Response, payload: TwoFactorLogin, background: BackgroundTasks,
                     db: Session = Depends(get_db)):
    user = load_user_from_token(payload.challenge, "two_factor", db)
    if not user.two_factor_enabled:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in again")
    codes_before = len(user.recovery_codes or [])
    user = _require_code(db, user, payload.code, status.HTTP_401_UNAUTHORIZED)
    used_recovery_code = len(user.recovery_codes or []) < codes_before
    if used_recovery_code:
        log_action(db, "auth.recovery_code_used", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    # A recovery code proves less than the phone itself, so it can't be used to skip later codes.
    if payload.trust_device and not used_recovery_code and trusted_devices.allowed(user):
        device = trusted_devices.trust(db, user, request, response)
        log_action(db, "auth.device_trusted", "user", entity_id=user.id, user=user,
                   ip_address=get_client_ip(request), changes={"device": device.label})
        _notify(background, user, f"{device.label} can now sign in without a code for 30 days. Your password is still needed.")
    return _signed_in(db, user, request)


@router.get("/trusted-devices", response_model=list[TrustedDeviceOut])
def list_trusted_devices(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    here = trusted_devices.current(db, user, request)
    return [
        TrustedDeviceOut(id=d.id, label=d.label, last_used_at=d.last_used_at, expires_at=d.expires_at, this_device=here is not None and d.id == here.id)
        for d in trusted_devices.live(db, user).order_by(TrustedDevice.last_used_at.desc())
    ]


@router.delete("/trusted-devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_trusted_device(device_id: int, request: Request, response: Response,
                          user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    device = db.query(TrustedDevice).filter(TrustedDevice.id == device_id, TrustedDevice.user_id == user.id).first()
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    here = trusted_devices.current(db, user, request)
    if here is not None and here.id == device.id:
        trusted_devices.forget_cookie(user, response)
    log_action(db, "auth.device_removed", "user", entity_id=user.id, user=user,
               ip_address=get_client_ip(request), changes={"device": device.label})
    db.delete(device)
    db.commit()


@router.post("/refresh", response_model=TokenOut)
@limiter.limit("60/minute")
def refresh(request: Request, db: Session = Depends(get_db)):
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bearer token required")
    user = load_user_from_token(header[7:], "refresh", db)
    return _tokens(db, user)


@router.post("/accept-invite", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/hour")
def accept_invite(request: Request, payload: AcceptInviteIn, background: BackgroundTasks, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    invite = db.query(Invite).filter(Invite.token_hash == token_hash).first()
    generic = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invite is invalid or has expired")
    if invite is None or invite.accepted_at is not None or as_utc(invite.expires_at) < datetime.now(timezone.utc):
        raise generic

    org = db.get(Organisation, invite.organisation_id)
    if org is None or not org.is_active:
        raise generic
    if db.query(User).filter(User.email == invite.email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    # This invite itself holds a seat, so only reject if other users+invites already fill the plan.
    if seats_used(db, org.id) - 1 >= org.total_seats:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="Seat limit reached for this organisation")

    user = User(
        organisation_id=org.id, email=invite.email, full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password), role=invite.role,
        # The link was only ever sent to this address, so opening it proves the address is theirs.
        email_verified_at=datetime.now(timezone.utc) if invite.sent_by_email else None,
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
    if user.must_verify_email:
        _send_verification(db, user, background)
    return _tokens(db, user)


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password", response_model=TokenOut)
@limiter.limit("10/hour")
def change_password(
    request: Request, payload: PasswordChange, background: BackgroundTasks,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Signs out every other device and ends all device trust. The caller gets fresh tokens and stays signed in."""
    if not verify_password(payload.current_password, user.hashed_password):
        raise _bad_request("Current password is incorrect")
    user.hashed_password = hash_password(payload.new_password)
    user.token_version += 1
    log_action(db, "auth.password_changed", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    _notify(background, user, "Your password was changed.")
    return _tokens(db, user)


# --- Email confirmation ---

@router.post("/verify-email", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/hour")
def verify_email(request: Request, payload: LinkIn, db: Session = Depends(get_db)):
    user = redeem_token(db, payload.token, "verify")
    if user is None:
        raise _bad_request("This link has expired or was already used. Sign in to get a new one.")
    if not user.email_verified:
        user.email_verified_at = datetime.now(timezone.utc)
        log_action(db, "auth.email_verified", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()


@router.post("/resend-verification", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour")
def resend_verification(request: Request, background: BackgroundTasks,
                        user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.email_verified:
        return
    if not settings.email_enabled:
        raise _bad_request("Email isn't set up on this server yet")
    if not _send_verification(db, user, background):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many emails sent. Wait an hour and try again.")


@router.post("/change-email", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour")
def change_unverified_email(request: Request, payload: ChangeEmailIn, background: BackgroundTasks,
                            user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Fix a mistyped address. Only possible before it is confirmed."""
    if user.email_verified:
        raise _bad_request("This email is already confirmed")
    if not verify_password(payload.password, user.hashed_password):
        raise _bad_request("Password is incorrect")
    email = payload.email.lower()
    if email != user.email and db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")
    log_action(db, "auth.email_changed", "user", entity_id=user.id, user=user,
               ip_address=get_client_ip(request), changes={"email": {"from": user.email, "to": email}})
    user.email = email
    if not _send_verification(db, user, background):  # also saves the new address
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Address saved, but too many emails were sent. Wait an hour, then ask for a new link.")


# --- Forgotten password ---

def _send_reset(email: str) -> None:
    from app.database import SessionLocal
    with SessionLocal() as db:
        user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
        link = create_link(db, user, "reset") if user else None
        db.commit()
        if link:
            send_email(user.email, *reset_message(user.full_name, f"{settings.APP_URL}/reset-password?token={link}"))


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
def forgot_password(request: Request, payload: EmailIn, background: BackgroundTasks):
    """The answer and its timing are the same whether or not the account exists."""
    if not settings.email_enabled and settings.ENVIRONMENT != "development":
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Password reset by email isn't set up on this server yet. Contact support.")
    background.add_task(_send_reset, payload.email.lower())
    return {"detail": "If that email has an account, a reset link is on its way."}


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/hour")
def reset_password(request: Request, payload: PasswordReset, background: BackgroundTasks, db: Session = Depends(get_db)):
    """Signs out every device. Two-factor stays on, so the link alone isn't enough to get in."""
    user = redeem_token(db, payload.token, "reset")
    if user is None:
        raise _bad_request("This link has expired or was already used. Ask for a new one.")
    user.hashed_password = hash_password(payload.password)
    user.token_version += 1
    user.email_verified_at = user.email_verified_at or datetime.now(timezone.utc)  # they opened mail sent to it
    log_action(db, "auth.password_reset", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    _notify(background, user, "Your password was reset using a link sent to this address.")


# --- Two-factor ---

@router.post("/two-factor/setup", response_model=TwoFactorSetupOut)
@limiter.limit("20/hour")
def two_factor_setup(request: Request, payload: PasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.must_verify_email:
        raise _bad_request("Confirm your email address first")
    if user.two_factor_enabled:
        raise _bad_request("Two-factor login is already on")
    if not verify_password(payload.password, user.hashed_password):
        raise _bad_request("Password is incorrect")
    secret, uri = two_factor.start_setup(user)
    db.commit()
    return TwoFactorSetupOut(secret=secret, uri=uri)


@router.post("/two-factor/enable", response_model=RecoveryCodesOut)
@limiter.limit("20/minute")
def two_factor_enable(request: Request, payload: CodeIn, background: BackgroundTasks,
                      user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.two_factor_enabled or not user.totp_secret:
        raise _bad_request("Start the setup again")
    user = _require_code(db, user, payload.code, status.HTTP_400_BAD_REQUEST, allow_recovery=False)
    user.totp_enabled_at = datetime.now(timezone.utc)
    codes = two_factor.new_recovery_codes(user)
    user.token_version += 1  # devices signed in with only a password must sign in again
    log_action(db, "auth.two_factor_on", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    _notify(background, user, "Two-factor login was turned on.")
    tokens = _tokens(db, user)
    return RecoveryCodesOut(recovery_codes=codes, access_token=tokens.access_token, refresh_token=tokens.refresh_token)


@router.post("/two-factor/disable", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/hour")
def two_factor_disable(request: Request, payload: PasswordAndCode, background: BackgroundTasks,
                       user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.two_factor_enabled:
        raise _bad_request("Two-factor login is already off")
    if not verify_password(payload.password, user.hashed_password):
        raise _bad_request("Password is incorrect")
    user = _require_code(db, user, payload.code, status.HTTP_400_BAD_REQUEST)
    two_factor.turn_off(user)
    db.query(TrustedDevice).filter(TrustedDevice.user_id == user.id).delete(synchronize_session=False)
    log_action(db, "auth.two_factor_off", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    _notify(background, user, "Two-factor login was turned off.")


@router.post("/two-factor/recovery-codes", response_model=RecoveryCodesOut)
@limiter.limit("20/hour")
def renew_recovery_codes(request: Request, payload: PasswordAndCode,
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.two_factor_enabled:
        raise _bad_request("Turn on two-factor login first")
    if not verify_password(payload.password, user.hashed_password):
        raise _bad_request("Password is incorrect")
    user = _require_code(db, user, payload.code, status.HTTP_400_BAD_REQUEST)
    codes = two_factor.new_recovery_codes(user)
    log_action(db, "auth.recovery_codes_renewed", "user", entity_id=user.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    return RecoveryCodesOut(recovery_codes=codes)
