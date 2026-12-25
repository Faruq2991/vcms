"""
Customer billing — OWNER only. Shows the organisation's plan, seats and payments,
and lets the owner ask to upgrade. No card details are ever taken here: payment
happens outside the system and the platform manager records it.
"""
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.security import get_client_ip, require_owner
from app.database import get_db
from app.models.billing import Plan, UpgradeRequest
from app.models.user import User
from app.schemas.billing import PaymentOut, PlanOut, UpgradeRequestIn, UpgradeRequestOut
from app.schemas.user import OrganisationOut
from app.services.audit_service import log_action
from app.services.subscriptions import read_settings, request_out, valid_payments
from app.services.team import seats_used

router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("")
def get_billing(db: Session = Depends(get_db), user: User = Depends(require_owner)):
    org = user.organisation
    open_request = db.query(UpgradeRequest).filter(
        UpgradeRequest.organisation_id == org.id, UpgradeRequest.status == "open"
    ).first()
    return {
        "organisation": OrganisationOut.model_validate(org),
        "plan_id": org.plan_id,
        "seats_used": seats_used(db, org.id),
        "plans": [PlanOut.model_validate(p) for p in
                  db.query(Plan).filter(Plan.is_published.is_(True)).order_by(Plan.price_ngn).all()],
        "payments": [PaymentOut.model_validate(p) for p in valid_payments(db, org.id).all()],
        "open_request": UpgradeRequestOut(**request_out(open_request)) if open_request else None,
        **read_settings(db),
    }


@router.post("/requests", response_model=UpgradeRequestOut, status_code=status.HTTP_201_CREATED)
def request_upgrade(payload: UpgradeRequestIn, request: Request,
                    db: Session = Depends(get_db), user: User = Depends(require_owner)):
    plan = db.query(Plan).filter(Plan.id == payload.plan_id, Plan.is_published.is_(True)).first()
    if not plan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan not found")
    # A new request replaces the one still waiting, so there is only ever one.
    db.query(UpgradeRequest).filter(
        UpgradeRequest.organisation_id == user.organisation_id, UpgradeRequest.status == "open"
    ).update({"status": "dismissed"})
    req = UpgradeRequest(organisation_id=user.organisation_id, plan_id=plan.id, months=payload.months,
                         note=payload.note, requested_by_id=user.id)
    db.add(req)
    db.flush()
    log_action(db, "billing.plan_requested", "upgrade_request", entity_id=req.id, user=user,
               ip_address=get_client_ip(request), changes={"plan": plan.name, "months": payload.months})
    db.commit()
    return request_out(req)


@router.delete("/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_request(request_id: int, db: Session = Depends(get_db), user: User = Depends(require_owner)):
    req = db.query(UpgradeRequest).filter(
        UpgradeRequest.id == request_id, UpgradeRequest.organisation_id == user.organisation_id,
        UpgradeRequest.status == "open",
    ).first()
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
    req.status = "dismissed"
    db.commit()
