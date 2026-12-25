"""
Dashboard router — summary statistics for the home screen.
"""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.financials import Financials, PaymentRecord
from app.models.vehicle import Vehicle, VehicleStatus
from app.models.user import User

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    # Vehicle counts by status
    status_counts = dict(
        db.query(Vehicle.status, func.count(Vehicle.id))
        .group_by(Vehicle.status)
        .all()
    )

    total = sum(status_counts.values())
    active = total - status_counts.get(VehicleStatus.DELIVERED, 0)

    # Financial summary
    fin_rows = db.query(
        func.sum(Financials.customs_duty + Financials.clearing_fee +
                 Financials.port_charges + Financials.transport_fee +
                 Financials.other_charges)
    ).scalar() or 0

    total_paid = db.query(func.sum(PaymentRecord.amount)).scalar() or 0
    outstanding = float(fin_rows) - float(total_paid)

    # Recent activity (last 10 audit logs)
    recent = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(10)
        .all()
    )

    return {
        "vehicles": {
            "total": total,
            "active": active,
            "by_status": {k.value: v for k, v in status_counts.items()},
        },
        "financials": {
            "total_billed": float(fin_rows),
            "total_paid": float(total_paid),
            "outstanding": outstanding,
        },
        "recent_activity": [
            {
                "id": log.id,
                "action": log.action,
                "entity_type": log.entity_type,
                "vehicle_id": log.vehicle_id,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in recent
        ],
    }
