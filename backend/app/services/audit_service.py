"""
Audit service — append-only record of significant actions.
"""
import logging
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.user import User

logger = logging.getLogger(__name__)


def log_action(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    shipment_id: Optional[int] = None,
    user: Optional[User] = None,
    changes: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
    organisation_id: Optional[int] = None,
) -> None:
    """
    Add an audit row to the current transaction (it commits with the business change).
    A SAVEPOINT keeps a failed audit insert from poisoning the main transaction.
    """
    try:
        with db.begin_nested():
            db.add(AuditLog(
                organisation_id=organisation_id if organisation_id is not None else (user.organisation_id if user else None),
                user_id=user.id if user else None,
                shipment_id=shipment_id,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                changes=changes,
                ip_address=ip_address,
            ))
    except Exception:
        logger.exception("Audit log write failed for action %s", action)
