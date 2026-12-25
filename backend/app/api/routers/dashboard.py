"""Dashboard summary. Every figure covers only the shipments the caller may see."""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import current_member
from app.core.tenancy import visible_shipments
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.financials import Financials, PaymentRecord
from app.models.user import User, UserRole
from app.models.shipment import Shipment, ShipmentStage

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(db: Session = Depends(get_db), user: User = Depends(current_member)):
    visible = visible_shipments(user)

    stage_counts = dict(
        db.query(Shipment.stage, func.count(Shipment.id))
        .filter(visible).group_by(Shipment.stage).all()
    )
    total = sum(stage_counts.values())
    active = total - stage_counts.get(ShipmentStage.PICKED_UP, 0)

    billed = db.query(func.sum(
        Financials.customs_duty + Financials.clearing_fee + Financials.port_charges
        + Financials.transport_fee + Financials.other_charges
    )).join(Shipment, Financials.shipment_id == Shipment.id).filter(visible).scalar() or 0
    paid = db.query(func.sum(PaymentRecord.amount)).join(Financials, PaymentRecord.financials_id == Financials.id).join(
        Shipment, Financials.shipment_id == Shipment.id).filter(visible, PaymentRecord.voided_at.is_(None)).scalar() or 0

    log = db.query(AuditLog).filter(AuditLog.organisation_id == user.organisation_id)
    if user.role == UserRole.STAFF:  # nothing about other people's jobs, sign-ins or the team
        log = log.join(Shipment, AuditLog.shipment_id == Shipment.id).filter(visible)
    recent = (log
              .order_by(AuditLog.created_at.desc()).limit(10).all())

    return {
        "shipments": {"total": total, "active": active,
                     "stuck": db.query(func.count(Shipment.id)).filter(visible, Shipment.stuck_filter()).scalar(),
                     "by_stage": {k.value: v for k, v in stage_counts.items()}},
        "financials": {"total_billed": float(billed), "total_paid": float(paid),
                       "outstanding": float(billed) - float(paid)},
        "recent_activity": [
            {"id": l.id, "action": l.action, "entity_type": l.entity_type, "shipment_id": l.shipment_id,
             "created_at": l.created_at.isoformat() if l.created_at else None}
            for l in recent
        ],
    }
