"""
Dashboard: what needs doing first. Every figure covers only the shipments the caller may see.
"""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.security import current_member
from app.core.tenancy import visible_shipments
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.financials import Financials, PaymentRecord
from app.models.shipment import Shipment, ShipmentStage
from app.models.user import User, UserRole
from app.schemas.shipment import ShipmentListOut

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

ACTIVITY = (
    "shipment.created", "shipment.updated", "shipment.stage_changed", "shipment.paar_changed", "shipment.assigned", "shipment.deleted",
    "document.uploaded", "document.deleted", "financials.updated", "payment.recorded", "payment.voided",
    "issue.opened", "issue.closed", "issue.reopened",
)


def _urgency(s: Shipment) -> tuple:
    """Demurrage first (longest over, then soonest to run out), then landed cargo by time in its stage, then what is still at sea."""
    pressing = s.days_left is not None and s.demurrage in ("over", "soon")
    return (0, s.days_left, s.stage_changed_at) if pressing else (1 + (s.stage == ShipmentStage.IN_TRANSIT), 0, s.stage_changed_at)


@router.get("")
def get_dashboard(db: Session = Depends(get_db), user: User = Depends(current_member)):
    visible = visible_shipments(user)
    active = db.query(Shipment).options(
        selectinload(Shipment.vehicles), selectinload(Shipment.containers), selectinload(Shipment.issues),
        selectinload(Shipment.documents), joinedload(Shipment.assigned_to),
    ).filter(visible, Shipment.stage != ShipmentStage.PICKED_UP).all()
    finished = db.query(func.count(Shipment.id)).filter(visible, Shipment.stage == ShipmentStage.PICKED_UP).scalar()

    by_stage = {ShipmentStage.PICKED_UP.value: finished} if finished else {}
    for s in active:
        by_stage[s.stage.value] = by_stage.get(s.stage.value, 0) + 1

    attention = sorted((s for s in active if s.needs_attention), key=_urgency)
    clocks = sorted(((c, s) for s in active for c in s.containers if c.days_left is not None), key=lambda cs: cs[0].days_left)
    missing = [s for s in active if s.missing_documents]

    billed = db.query(func.sum(
        Financials.customs_duty + Financials.clearing_fee + Financials.port_charges
        + Financials.transport_fee + Financials.other_charges
    )).join(Shipment, Financials.shipment_id == Shipment.id).filter(visible).scalar() or 0
    paid = db.query(func.sum(PaymentRecord.amount)).join(Financials, PaymentRecord.financials_id == Financials.id).join(
        Shipment, Financials.shipment_id == Shipment.id).filter(visible, PaymentRecord.voided_at.is_(None)).scalar() or 0

    log = db.query(AuditLog).options(joinedload(AuditLog.user), joinedload(AuditLog.shipment)).filter(
        AuditLog.organisation_id == user.organisation_id, AuditLog.action.in_(ACTIVITY))
    if user.role == UserRole.STAFF:
        log = log.join(Shipment, AuditLog.shipment_id == Shipment.id).filter(visible)

    return {
        "shipments": {
            "total": len(active) + finished, "active": len(active), "by_stage": by_stage,
            "stuck": sum(s.is_stuck for s in active),
            "open_issues": sum(len(s.open_issues) for s in active),
            "unassigned": None if user.role == UserRole.STAFF else sum(s.assigned_to_id is None for s in active),
        },
        "attention": [ShipmentListOut.model_validate(s) for s in attention[:10]],
        "attention_total": len(attention),
        "containers": [{
            "number": c.number, "shipment_id": s.id, "client_name": s.client_name,
            "last_free_day": c.last_free_day, "days_left": c.days_left,
        } for c, s in clocks[:8]],
        "containers_total": len(clocks),
        # Landed, but nobody has said how many free days there are
        "containers_without_clock": sum(c.days_left is None for s in active if s.stage != ShipmentStage.IN_TRANSIT for c in s.containers),
        "missing_documents": [{"shipment_id": s.id, "title": s.title, "client_name": s.client_name, "missing": s.missing_documents}
                              for s in sorted(missing, key=lambda s: (-len(s.missing_documents), s.id))[:6]],
        "missing_documents_total": len(missing),
        "financials": {"total_billed": float(billed), "total_paid": float(paid), "outstanding": float(billed) - float(paid)},
        "recent_activity": [{
            "id": a.id, "action": a.action, "by": a.user.full_name if a.user else None, "changes": a.changes,
            "shipment_id": a.shipment_id, "title": a.shipment.title if a.shipment else None, "created_at": a.created_at,
        } for a in log.order_by(AuditLog.id.desc()).limit(10)],
    }
