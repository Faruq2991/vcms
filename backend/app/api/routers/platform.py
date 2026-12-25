"""
Platform management — for the operator of the service.

Privacy rule: these endpoints return account and billing details plus COUNTS of
shipments. They never return a shipment, document, client or customer payment.
"""
from datetime import datetime, timedelta, timezone
from typing import List

from dateutil.relativedelta import relativedelta
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.config import get_settings
from app.core.security import get_client_ip, require_platform_admin
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.billing import Plan, PlatformSetting, SubscriptionPayment, UpgradeRequest
from app.models.organisation import Invite, Organisation, as_utc
from app.models.user import User, UserRole
from app.models.shipment import Shipment
from app.schemas.billing import (
    ExtendTrialIn, OrganisationUpdate, PaymentIn, PaymentOut, PlanAdminOut, PlanIn, PlatformSettings, UpgradeRequestOut,
)
from app.services.audit_service import log_action
from app.services.email_service import notice_message, send_email, send_now
from app.services.two_factor import turn_off
from app.services.subscriptions import read_settings, record_payment, request_out, valid_payments, void_payment

router = APIRouter(prefix="/platform", tags=["platform"], dependencies=[Depends(require_platform_admin)])


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _month_start(dt: datetime) -> datetime:
    return dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _get_org(db: Session, org_id: int) -> Organisation:
    org = db.get(Organisation, org_id)
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organisation not found")
    return org


def _get_plan(db: Session, plan_id: int) -> Plan:
    plan = db.get(Plan, plan_id)
    if not plan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan not found")
    return plan


def _summaries(db: Session, orgs: List[Organisation]) -> List[dict]:
    """Rows for the organisation list, using grouped queries rather than one set per organisation."""
    ids = [o.id for o in orgs]
    active = dict(db.query(User.organisation_id, func.count(User.id))
                  .filter(User.organisation_id.in_(ids), User.is_active.is_(True)).group_by(User.organisation_id))
    pending = dict(db.query(Invite.organisation_id, func.count(Invite.id))
                   .filter(Invite.organisation_id.in_(ids), Invite.accepted_at.is_(None), Invite.expires_at > _now())
                   .group_by(Invite.organisation_id))
    seen = dict(db.query(User.organisation_id, func.max(User.last_active_at))
                .filter(User.organisation_id.in_(ids)).group_by(User.organisation_id))
    owners = {u.organisation_id: u for u in
              db.query(User).filter(User.organisation_id.in_(ids), User.role == UserRole.OWNER)}
    return [{
        "id": o.id, "name": o.name, "account_type": o.account_type, "status": o.status,
        "plan_id": o.plan_id, "plan_name": o.plan_name,
        "seats_used": active.get(o.id, 0) + pending.get(o.id, 0),
        "total_seats": o.total_seats, "extra_seats": o.extra_seats,
        "trial_ends_at": o.trial_ends_at, "paid_until": o.paid_until, "access_ends_at": o.access_ends_at,
        "last_active_at": seen.get(o.id), "created_at": o.created_at,
        "owner_name": owners[o.id].full_name if o.id in owners else None,
        "owner_email": owners[o.id].email if o.id in owners else None,
    } for o in orgs]


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    now = _now()
    orgs = _summaries(db, db.query(Organisation).options(joinedload(Organisation.plan)).all())
    prices = {p.id: float(p.price_ngn) for p in db.query(Plan)}
    counts = {s: 0 for s in ("active", "trial", "trial_ended", "overdue", "suspended")}
    for o in orgs:
        counts[o["status"]] += 1

    # Last six months, bucketed here so it works the same on every database.
    months = [_month_start(now) - relativedelta(months=n) for n in range(5, -1, -1)]
    since = months[0]
    trend = {m.strftime("%Y-%m"): {"month": m.strftime("%Y-%m"), "signups": 0, "shipments": 0, "revenue": 0.0} for m in months}

    def add(when: datetime, field: str, value) -> None:
        bucket = trend.get(as_utc(when).astimezone(timezone.utc).strftime("%Y-%m"))
        if bucket is not None:  # ignore anything dated outside the window
            bucket[field] += value

    for (created,) in db.query(Organisation.created_at).filter(Organisation.created_at >= since):
        add(created, "signups", 1)
    for (created,) in db.query(Shipment.created_at).filter(Shipment.created_at >= since):
        add(created, "shipments", 1)
    for paid_at, amount in db.query(SubscriptionPayment.paid_at, SubscriptionPayment.amount_ngn).filter(
            SubscriptionPayment.paid_at >= since, SubscriptionPayment.voided_at.is_(None)):
        add(paid_at, "revenue", float(amount))

    requests = (db.query(UpgradeRequest).filter(UpgradeRequest.status == "open")
                .order_by(UpgradeRequest.created_at).all())
    return {
        "counts": {"total": len(orgs), **counts},
        "recurring_ngn": sum(prices.get(o["plan_id"], 0) for o in orgs if o["status"] == "active"),
        "active_users_30d": db.query(func.count(User.id)).filter(
            User.organisation_id.isnot(None), User.last_active_at >= now - timedelta(days=30)).scalar(),
        "trend": list(trend.values()),
        "schedule": sorted((o for o in orgs if o["access_ends_at"] and o["status"] != "suspended"
                            and now - timedelta(days=30) < o["access_ends_at"]),
                           key=lambda o: o["access_ends_at"])[:12],
        "requests": [UpgradeRequestOut(**request_out(r)) for r in requests],
        "published_plans": db.query(Plan).filter(Plan.is_published.is_(True)).count(),
        "email_enabled": get_settings().email_enabled,
        "payment_instructions_set": bool(read_settings(db)["payment_instructions"].strip()),
    }


@router.get("/organisations")
def list_organisations(db: Session = Depends(get_db)):
    return _summaries(db, db.query(Organisation).options(joinedload(Organisation.plan))
                      .order_by(Organisation.created_at.desc()).all())


@router.get("/organisations/{org_id}")
def get_organisation(org_id: int, db: Session = Depends(get_db)):
    org = _get_org(db, org_id)
    shipments = db.query(func.count(Shipment.id)).filter(Shipment.organisation_id == org_id)
    history = (db.query(AuditLog).filter(AuditLog.organisation_id == org_id, AuditLog.action.like("platform.%"))
               .order_by(AuditLog.id.desc()).limit(50).all())
    latest = valid_payments(db, org_id).first()
    open_request = db.query(UpgradeRequest).filter(
        UpgradeRequest.organisation_id == org_id, UpgradeRequest.status == "open").first()
    return {
        **_summaries(db, [org])[0],
        "plan_features": org.plan.features if org.plan else [],
        "plan_price_ngn": float(org.plan.price_ngn) if org.plan else None,
        "shipments_total": shipments.scalar(),
        "shipments_this_month": shipments.filter(Shipment.created_at >= _month_start(_now())).scalar(),
        "members": [{"id": u.id, "full_name": u.full_name, "email": u.email, "role": u.role.value,
                     "is_active": u.is_active, "last_active_at": u.last_active_at,
                     "email_verified": u.email_verified, "two_factor_enabled": u.two_factor_enabled}
                    for u in db.query(User).filter(User.organisation_id == org_id).order_by(User.created_at)],
        "payments": [PaymentOut.model_validate(p) for p in db.query(SubscriptionPayment)
                     .filter(SubscriptionPayment.organisation_id == org_id).order_by(SubscriptionPayment.id.desc())],
        "voidable_payment_id": latest.id if latest else None,
        "open_request": UpgradeRequestOut(**request_out(open_request)) if open_request else None,
        "history": [{"id": h.id, "action": h.action, "changes": h.changes, "created_at": h.created_at,
                     "by": h.user.full_name if h.user else None} for h in history],
    }


def _log(db, request, admin, org, action, changes):
    log_action(db, f"platform.{action}", "organisation", entity_id=org.id, user=admin,
               organisation_id=org.id, ip_address=get_client_ip(request), changes=changes)


@router.patch("/organisations/{org_id}")
def update_organisation(org_id: int, payload: OrganisationUpdate, request: Request,
                        db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    org = _get_org(db, org_id)
    if payload.is_active is not None and payload.is_active != org.is_active:
        org.is_active = payload.is_active
        _log(db, request, admin, org, "reactivated" if payload.is_active else "suspended", None)
    if payload.extra_seats is not None and payload.extra_seats != org.extra_seats:
        _log(db, request, admin, org, "extra_seats_changed", {"from": org.extra_seats, "to": payload.extra_seats})
        org.extra_seats = payload.extra_seats
    if payload.plan_id is not None and payload.plan_id != org.plan_id:
        plan = _get_plan(db, payload.plan_id)
        _log(db, request, admin, org, "plan_changed", {"from": org.plan_name, "to": plan.name})
        org.plan_id = plan.id
    db.commit()
    return get_organisation(org_id, db)


@router.post("/organisations/{org_id}/extend-trial")
def extend_trial(org_id: int, payload: ExtendTrialIn, request: Request,
                 db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    org = _get_org(db, org_id)
    if org.paid_until and as_utc(org.paid_until) > _now():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="This organisation is on a paid plan, so there is no trial to extend")
    start = max(_now(), as_utc(org.trial_ends_at)) if org.trial_ends_at else _now()
    org.trial_ends_at = start + timedelta(days=payload.days)
    _log(db, request, admin, org, "trial_extended", {"days": payload.days, "to": org.trial_ends_at.date().isoformat()})
    db.commit()
    return get_organisation(org_id, db)


@router.post("/organisations/{org_id}/payments", status_code=status.HTTP_201_CREATED)
def add_payment(org_id: int, payload: PaymentIn, request: Request,
                db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    org = _get_org(db, org_id)
    plan = _get_plan(db, payload.plan_id)
    p = record_payment(db, org, plan, payload.months, payload.amount_ngn, payload.method, payload.reference, admin.id)
    _log(db, request, admin, org, "payment_recorded",
         {"amount": str(payload.amount_ngn), "plan": plan.name, "to": p.period_end.date().isoformat()})
    db.commit()
    return get_organisation(org_id, db)


@router.post("/organisations/{org_id}/payments/{payment_id}/void")
def void(org_id: int, payment_id: int, request: Request,
         db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    org = _get_org(db, org_id)
    latest = valid_payments(db, org_id).first()
    if latest is None or latest.id != payment_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only the latest payment can be voided")
    void_payment(db, org, latest)
    _log(db, request, admin, org, "payment_voided", {"amount": str(latest.amount_ngn), "plan": latest.plan_name})
    db.commit()
    return get_organisation(org_id, db)


@router.post("/requests/{request_id}/dismiss", status_code=status.HTTP_204_NO_CONTENT)
def dismiss_request(request_id: int, request: Request,
                    db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    req = db.query(UpgradeRequest).filter(UpgradeRequest.id == request_id, UpgradeRequest.status == "open").first()
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
    req.status = "dismissed"
    _log(db, request, admin, req.organisation, "request_dismissed", {"plan": req.plan.name})
    db.commit()


@router.get("/plans", response_model=List[PlanAdminOut])
def list_plans(db: Session = Depends(get_db)):
    used = dict(db.query(Organisation.plan_id, func.count(Organisation.id)).group_by(Organisation.plan_id))
    return [PlanAdminOut(id=p.id, name=p.name, description=p.description, price_ngn=float(p.price_ngn),
                         seat_limit=p.seat_limit, features=p.features, is_published=p.is_published,
                         organisations=used.get(p.id, 0))
            for p in db.query(Plan).order_by(Plan.price_ngn, Plan.id)]


def _save_plan(db: Session, plan: Plan, payload: PlanIn, request: Request, admin: User, action: str) -> dict:
    for field, value in payload.model_dump().items():
        setattr(plan, field, value)
    db.add(plan)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A plan with this name already exists")
    log_action(db, f"platform.{action}", "plan", entity_id=plan.id, user=admin, ip_address=get_client_ip(request),
               changes=payload.model_dump(mode="json"))
    db.commit()
    return {"id": plan.id}


@router.post("/plans", status_code=status.HTTP_201_CREATED)
def create_plan(payload: PlanIn, request: Request,
                db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    return _save_plan(db, Plan(), payload, request, admin, "plan_created")


@router.put("/plans/{plan_id}")
def update_plan(plan_id: int, payload: PlanIn, request: Request,
                db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    return _save_plan(db, _get_plan(db, plan_id), payload, request, admin, "plan_updated")


@router.get("/settings", response_model=PlatformSettings)
def get_platform_settings(db: Session = Depends(get_db)):
    return read_settings(db)


@router.put("/settings", response_model=PlatformSettings)
def save_platform_settings(payload: PlatformSettings, request: Request,
                           db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    for key, value in payload.model_dump().items():
        db.merge(PlatformSetting(key=key, value=value.strip()))
    log_action(db, "platform.settings_updated", "settings", user=admin, ip_address=get_client_ip(request),
               changes=payload.model_dump())
    db.commit()
    return read_settings(db)


@router.post("/organisations/{org_id}/reset-owner-two-factor")
def reset_owner_two_factor(org_id: int, request: Request, background: BackgroundTasks,
                           db: Session = Depends(get_db), admin: User = Depends(require_platform_admin)):
    """
    For an owner who lost their phone and recovery codes. It gives the platform
    manager no access: the owner still needs their password, and is told by email.
    """
    org = _get_org(db, org_id)
    owner = db.query(User).filter(User.organisation_id == org_id, User.role == UserRole.OWNER).first()
    if not owner or not owner.two_factor_enabled:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The owner doesn't have two-factor login on")
    turn_off(owner)
    owner.token_version += 1
    _log(db, request, admin, org, "owner_two_factor_reset", {"owner": owner.email})
    db.commit()
    background.add_task(send_email, owner.email, *notice_message(owner.full_name, f"{get_settings().APP_NAME} support turned off your two-factor login."))
    return get_organisation(org_id, db)


@router.get("/email")
def email_status():
    s = get_settings()
    return {"enabled": s.email_enabled, "host": s.SMTP_HOST, "sender": s.EMAIL_FROM or s.SMTP_USER, "app_url": s.APP_URL}


@router.post("/email/test")
def send_test_email(admin: User = Depends(require_platform_admin)):
    if not get_settings().email_enabled:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Set SMTP_HOST in the .env file first")
    try:
        send_now(admin.email, f"{get_settings().APP_NAME} test email", f"Email from {get_settings().APP_NAME} is working.\n")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"The mail server refused it: {exc}")
    return {"sent_to": admin.email}
