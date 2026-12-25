"""Dashboard summary — every figure is computed for the caller's organisation only."""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import current_member
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.financials import Financials, PaymentRecord
from app.models.user import User
from app.models.shipment import Shipment, ShipmentStatus

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(db: Session = Depends(get_db), user: User = Depends(current_member)):
    org = user.organisation_id

    status_counts = dict(
        db.query(Shipment.status, func.count(Shipment.id))
        .filter(Shipment.organisation_id == org).group_by(Shipment.status).all()
    )
    total = sum(status_counts.values())
    active = total - status_counts.get(ShipmentStatus.DELIVERED, 0)

    billed = db.query(func.sum(
        Financials.customs_duty + Financials.clearing_fee + Financials.port_charges
        + Financials.transport_fee + Financials.other_charges
    )).filter(Financials.organisation_id == org).scalar() or 0
    paid = db.query(func.sum(PaymentRecord.amount)).filter(
        PaymentRecord.organisation_id == org, PaymentRecord.voided_at.is_(None)).scalar() or 0

    recent = (db.query(AuditLog).filter(AuditLog.organisation_id == org)
              .order_by(AuditLog.created_at.desc()).limit(10).all())

    return {
        "shipments": {"total": total, "active": active,
                     "by_status": {k.value: v for k, v in status_counts.items()}},
        "financials": {"total_billed": float(billed), "total_paid": float(paid),
                       "outstanding": float(billed) - float(paid)},
        "recent_activity": [
            {"id": l.id, "action": l.action, "entity_type": l.entity_type, "shipment_id": l.shipment_id,
             "created_at": l.created_at.isoformat() if l.created_at else None}
            for l in recent
        ],
    }
