"""
Audit service — records every significant action to the audit log.
Call log_action() after any state-changing operation.
"""
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.user import User


def log_action(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    vehicle_id: Optional[int] = None,
    user: Optional[User] = None,
    changes: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> None:
    """
    Append an immutable audit record.
    Never raises — a failed audit log should not break the main operation.
    """
    try:
        log = AuditLog(
            user_id=user.id if user else None,
            vehicle_id=vehicle_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            changes=changes,
            ip_address=ip_address,
        )
        db.add(log)
        db.flush()
    except Exception:
        # Swallow audit errors — never let them abort a business transaction
        pass
