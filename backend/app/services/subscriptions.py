"""Subscription rules shared by the platform and customer billing endpoints."""
from datetime import datetime, timezone
from typing import Optional

from dateutil.relativedelta import relativedelta
from sqlalchemy.orm import Session

from app.models.billing import Plan, PlatformSetting, SubscriptionPayment, UpgradeRequest
from app.models.organisation import Organisation

SETTING_KEYS = ("payment_instructions", "support_contact")


def record_payment(db: Session, org: Organisation, plan: Plan, months: int, amount, method: str,
                   reference: Optional[str], recorded_by_id: int) -> SubscriptionPayment:
    """New time starts when the current trial or paid period ends, so paying early never loses days."""
    now = datetime.now(timezone.utc)
    start = max(now, org.access_ends_at or now)
    payment = SubscriptionPayment(
        organisation_id=org.id, plan_id=plan.id, plan_name=plan.name, months=months,
        amount_ngn=amount, method=method, reference=reference, paid_at=now,
        period_start=start, period_end=start + relativedelta(months=months), recorded_by_id=recorded_by_id,
    )
    db.add(payment)
    org.plan_id = plan.id
    org.paid_until = payment.period_end
    db.query(UpgradeRequest).filter(
        UpgradeRequest.organisation_id == org.id, UpgradeRequest.status == "open"
    ).update({"status": "done"})
    db.flush()
    return payment


def valid_payments(db: Session, org_id: int):
    return db.query(SubscriptionPayment).filter(
        SubscriptionPayment.organisation_id == org_id, SubscriptionPayment.voided_at.is_(None)
    ).order_by(SubscriptionPayment.id.desc())


def void_payment(db: Session, org: Organisation, payment: SubscriptionPayment) -> None:
    """Undo the latest payment: the organisation returns to where the previous one left it."""
    payment.voided_at = datetime.now(timezone.utc)
    db.flush()
    previous = valid_payments(db, org.id).first()
    org.paid_until = previous.period_end if previous else None
    org.plan_id = previous.plan_id if previous else None


def request_out(r: UpgradeRequest) -> dict:
    return {
        "id": r.id, "organisation_id": r.organisation_id, "organisation_name": r.organisation.name,
        "plan_id": r.plan_id, "plan_name": r.plan.name, "months": r.months, "note": r.note,
        "requested_by": r.requested_by.full_name if r.requested_by else None,
        "status": r.status, "created_at": r.created_at,
    }


def read_settings(db: Session) -> dict:
    rows = {s.key: s.value for s in db.query(PlatformSetting).filter(PlatformSetting.key.in_(SETTING_KEYS))}
    return {k: rows.get(k, "") for k in SETTING_KEYS}
