"""
Financials router — view/edit costs, record payments.

Security: Payment records are IMMUTABLE once created.
No endpoint exists to edit or delete a payment record — this is by design.
Any correction is made by recording a new payment with an explanatory note.
"""
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.security import get_client_ip, get_current_user, require_staff_or_admin
from app.database import get_db
from app.models.financials import Financials, PaymentRecord
from app.models.vehicle import Vehicle
from app.models.user import User
from app.models.webhook import WebhookEvent
from app.schemas.financials import FinancialsOut, FinancialsUpdate, PaymentIn, PaymentOut
from app.services.audit_service import log_action
from app.services.webhook_service import dispatch_event

router = APIRouter(prefix="/vehicles/{vehicle_id}/financials", tags=["financials"])


def _get_financials_or_404(vehicle_id: int, db: Session) -> Financials:
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found")

    fin = db.query(Financials).filter(Financials.vehicle_id == vehicle_id).first()
    if not fin:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Financials record not found")
    return fin


@router.get("", response_model=FinancialsOut)
def get_financials(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    fin = _get_financials_or_404(vehicle_id, db)
    return FinancialsOut.from_orm_with_computed(fin)


@router.patch("", response_model=FinancialsOut)
def update_costs(
    vehicle_id: int,
    payload: FinancialsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    fin = _get_financials_or_404(vehicle_id, db)

    changes = {}
    for field, value in payload.model_dump(exclude_unset=True).items():
        old = getattr(fin, field)
        if old != value:
            changes[field] = {"from": str(old), "to": str(value)}
            setattr(fin, field, value)

    if changes:
        log_action(
            db, "financials.updated", "financials",
            entity_id=fin.id, vehicle_id=vehicle_id,
            user=current_user, changes=changes, ip_address=get_client_ip(request),
        )

    db.commit()
    db.refresh(fin)
    return FinancialsOut.from_orm_with_computed(fin)


@router.post("/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
def record_payment(
    vehicle_id: int,
    payload: PaymentIn,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    fin = _get_financials_or_404(vehicle_id, db)
    vehicle = db.get(Vehicle, vehicle_id)

    paid_at = payload.paid_at or datetime.now(timezone.utc)

    payment = PaymentRecord(
        financials_id=fin.id,
        amount=payload.amount,
        currency=payload.currency,
        payment_method=payload.payment_method,
        reference=payload.reference,
        notes=payload.notes,
        paid_at=paid_at,
        recorded_by_id=current_user.id,
    )
    db.add(payment)
    log_action(
        db, "payment.recorded", "payment",
        entity_id=None, vehicle_id=vehicle_id,
        user=current_user, ip_address=get_client_ip(request),
        changes={"amount": str(payload.amount), "currency": payload.currency, "reference": payload.reference},
    )
    db.commit()
    db.refresh(payment)

    background_tasks.add_task(
        dispatch_event, db, WebhookEvent.PAYMENT_RECORDED,
        {"vehicle_id": vehicle_id, "vin": vehicle.vin,
         "amount": float(payload.amount), "currency": payload.currency}
    )

    return payment


@router.get("/payments", response_model=List[PaymentOut])
def list_payments(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    fin = _get_financials_or_404(vehicle_id, db)
    return fin.payments
