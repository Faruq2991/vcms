"""
Team management — OWNER only. Everything is scoped to the owner's own organisation.
Invites carry a one-time token; the owner shares the link, the invitee sets their own password.
"""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.security import require_manager, ensure_writable, get_client_ip, require_owner
from app.database import get_db
from app.models.organisation import Invite, Organisation
from app.models.shipment import Shipment, ShipmentStage
from app.models.user import User, UserRole
from app.schemas.user import AssigneeOut, InviteCreate, InviteCreated, InviteOut, MemberUpdate, UserOut
from app.services.audit_service import log_action
from app.services.email_service import invite_message, notice_message, send_email
from app.services.issues import refresh_handlers
from app.services.team import seats_used
from app.services.two_factor import turn_off

router = APIRouter(prefix="/team", tags=["team"])

INVITE_DAYS = 7
settings = get_settings()


@router.get("/members", response_model=List[UserOut])
def list_members(db: Session = Depends(get_db), user: User = Depends(require_owner)):
    return db.query(User).filter(User.organisation_id == user.organisation_id).order_by(User.created_at).all()


@router.get("/assignees", response_model=List[AssigneeOut])
def list_assignees(db: Session = Depends(get_db), user: User = Depends(require_manager)):
    """Names to choose from when assigning a job."""
    return db.query(User).filter(
        User.organisation_id == user.organisation_id, User.is_active.is_(True)).order_by(User.full_name).all()


@router.get("/invites", response_model=List[InviteOut])
def list_invites(db: Session = Depends(get_db), user: User = Depends(require_owner)):
    return db.query(Invite).filter(
        Invite.organisation_id == user.organisation_id,
        Invite.accepted_at.is_(None),
        Invite.expires_at > datetime.now(timezone.utc),
    ).order_by(Invite.created_at.desc()).all()


@router.post("/invites", response_model=InviteCreated, status_code=status.HTTP_201_CREATED)
def create_invite(
    payload: InviteCreate, request: Request, background: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(require_owner),
):
    ensure_writable(user)
    org = db.get(Organisation, user.organisation_id)
    if seats_used(db, org.id) >= org.total_seats:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED,
                            detail=f"Your plan allows {org.total_seats} seat(s). Upgrade to add more people.")
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This email already has an account")

    token = secrets.token_urlsafe(32)
    invite = Invite(
        organisation_id=org.id, email=email, role=UserRole(payload.role),
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
        expires_at=datetime.now(timezone.utc) + timedelta(days=INVITE_DAYS),
        created_by_id=user.id, sent_by_email=settings.email_enabled,
    )
    db.add(invite)
    db.flush()
    log_action(db, "team.invited", "invite", entity_id=invite.id, user=user,
               ip_address=get_client_ip(request), changes={"email": email, "role": payload.role})
    db.commit()
    db.refresh(invite)
    out = InviteCreated(**InviteOut.model_validate(invite).model_dump())
    if invite.sent_by_email:
        background.add_task(send_email, email, *invite_message(org.name, f"{settings.APP_URL}/accept-invite?token={token}"))
    else:
        out.token = token
    return out


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invite(invite_id: int, db: Session = Depends(get_db), user: User = Depends(require_owner)):
    invite = db.query(Invite).filter(Invite.id == invite_id, Invite.organisation_id == user.organisation_id).first()
    if not invite:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")
    db.delete(invite)
    db.commit()


@router.patch("/members/{member_id}", response_model=UserOut)
def update_member(
    member_id: int, payload: MemberUpdate, request: Request,
    db: Session = Depends(get_db), user: User = Depends(require_owner),
):
    member = db.query(User).filter(User.id == member_id, User.organisation_id == user.organisation_id).first()
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    if member.role == UserRole.OWNER:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The owner cannot be changed")

    changes = {}
    if payload.role is not None and UserRole(payload.role) != member.role:
        changes["role"] = {"from": member.role.value, "to": payload.role}
        member.role = UserRole(payload.role)
    if payload.is_active is not None and payload.is_active != member.is_active:
        if payload.is_active:
            ensure_writable(user)
            org = db.get(Organisation, user.organisation_id)
            if seats_used(db, org.id) >= org.total_seats:
                raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="Seat limit reached")
        changes["is_active"] = {"from": member.is_active, "to": payload.is_active}
        member.is_active = payload.is_active
        if not payload.is_active:  # their open jobs go back to be handed out again
            freed = db.query(Shipment).filter(
                Shipment.organisation_id == user.organisation_id, Shipment.assigned_to_id == member.id,
                Shipment.stage != ShipmentStage.PICKED_UP).update({"assigned_to_id": None})
            changes["shipments_unassigned"] = freed
    if changes:
        refresh_handlers(db, user.organisation_id)
        log_action(db, "team.member_updated", "user", entity_id=member.id, user=user,
                   ip_address=get_client_ip(request), changes=changes)
    db.commit()
    db.refresh(member)
    return member


@router.post("/members/{member_id}/reset-two-factor", response_model=UserOut)
def reset_member_two_factor(
    member_id: int, request: Request, background: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(require_owner),
):
    """For someone who lost their phone and their recovery codes. They still need their password."""
    member = db.query(User).filter(User.id == member_id, User.organisation_id == user.organisation_id).first()
    if not member or member.id == user.id or not member.two_factor_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    turn_off(member)
    member.token_version += 1
    log_action(db, "team.two_factor_reset", "user", entity_id=member.id, user=user, ip_address=get_client_ip(request))
    db.commit()
    background.add_task(send_email, member.email, *notice_message(member.full_name, f"{user.full_name} turned off your two-factor login."))
    return member
