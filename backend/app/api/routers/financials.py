"""
Financials — view: any member. Edit costs / record payments: managers+.
Payment records are never edited or deleted. A mistake is voided and stays in the list.
"""
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.security import current_member, get_client_ip, require_manager, writes_need_live_plan
from app.core.tenancy import get_owned
from app.database import get_db
from app.models.financials import Financials, PaymentRecord
from app.models.user import User
from app.models.shipment import Shipment
from app.models.webhook import WebhookEvent
from app.schemas.financials import FinancialsOut, FinancialsUpdate, PaymentIn, PaymentOut
from app.services.audit_service import log_action
from app.services.webhook_service import dispatch_event, shipment_ref

router = APIRouter(prefix="/shipments/{shipment_id}/financials", tags=["financials"], dependencies=[Depends(writes_need_live_plan)])


def _get_fin(db: Session, shipment_id: int, user: User) -> Financials:
    get_owned(db, Shipment, shipment_id, user, "Shipment")
    fin = db.query(Financials).filter(
        Financials.shipment_id == shipment_id, Financials.organisation_id == user.organisation_id
    ).first()
    if not fin:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Financials not found")
    return fin


@router.get("", response_model=FinancialsOut)
def get_financials(shipment_id: int, db: Session = Depends(get_db), user: User = Depends(current_member)):
    return FinancialsOut.from_orm_with_computed(_get_fin(db, shipment_id, user))


@router.patch("", response_model=FinancialsOut)
def update_costs(
    shipment_id: int, payload: FinancialsUpdate, request: Request,
    db: Session = Depends(get_db), user: User = Depends(require_manager),
):
    fin = _get_fin(db, shipment_id, user)
    changes = {}
    for field, value in payload.model_dump(exclude_unset=True).items():
        old = getattr(fin, field)
        if old != value:
            changes[field] = {"from": str(old), "to": str(value)}
            setattr(fin, field, value)
    if changes:
        log_action(db, "financials.updated", "financials", entity_id=fin.id, shipment_id=shipment_id,
                   user=user, changes=changes, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(fin)
    return FinancialsOut.from_orm_with_computed(fin)


@router.post("/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
def record_payment(
    shipment_id: int, payload: PaymentIn, request: Request, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(require_manager),
):
    fin = _get_fin(db, shipment_id, user)
    shipment = db.get(Shipment, shipment_id)

    payment = PaymentRecord(
        organisation_id=user.organisation_id, financials_id=fin.id,
        amount=payload.amount, currency=fin.currency, payment_method=payload.payment_method,
        reference=payload.reference, notes=payload.notes,
        paid_at=payload.paid_at or datetime.now(timezone.utc), recorded_by_id=user.id,
    )
    db.add(payment)
    log_action(db, "payment.recorded", "payment", shipment_id=shipment_id, user=user,
               ip_address=get_client_ip(request),
               changes={"amount": str(payload.amount), "currency": fin.currency, "reference": payload.reference})
    db.commit()
    db.refresh(payment)

    background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.PAYMENT_RECORDED,
                              {**shipment_ref(shipment),
                               "amount": str(payload.amount), "currency": fin.currency})
    return payment


@router.get("/payments", response_model=List[PaymentOut])
def list_payments(shipment_id: int, db: Session = Depends(get_db), user: User = Depends(current_member)):
    return _get_fin(db, shipment_id, user).payments


@router.post("/payments/{payment_id}/void", response_model=FinancialsOut)
def void_payment(
    shipment_id: int, payment_id: int, request: Request,
    db: Session = Depends(get_db), user: User = Depends(require_manager),
):
    fin = _get_fin(db, shipment_id, user)
    payment = next((p for p in fin.payments if p.id == payment_id and p.voided_at is None), None)
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    payment.voided_at = datetime.now(timezone.utc)
    log_action(db, "payment.voided", "payment", entity_id=payment.id, shipment_id=shipment_id, user=user,
               ip_address=get_client_ip(request), changes={"amount": str(payment.amount), "reference": payment.reference})
    db.commit()
    db.refresh(fin)
    return FinancialsOut.from_orm_with_computed(fin)
