"""
Platform admin — the operator of the service (you). Manages organisations
(suspend, seat limits, plan) but has no endpoint that reads vehicles,
documents or payments, so tenant data stays private even from this role.
"""
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_client_ip, require_platform_admin
from app.database import get_db
from app.models.organisation import Organisation
from app.models.user import User
from app.schemas.user import OrganisationAdminUpdate, OrganisationOut
from app.services.audit_service import log_action

router = APIRouter(prefix="/platform", tags=["platform"])


@router.get("/organisations", response_model=List[OrganisationOut])
def list_organisations(db: Session = Depends(get_db), _: User = Depends(require_platform_admin)):
    return db.query(Organisation).order_by(Organisation.created_at.desc()).all()


@router.patch("/organisations/{org_id}", response_model=OrganisationOut)
def update_organisation(
    org_id: int, payload: OrganisationAdminUpdate, request: Request,
    db: Session = Depends(get_db), admin: User = Depends(require_platform_admin),
):
    org = db.get(Organisation, org_id)
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organisation not found")
    changes = {}
    for field, value in payload.model_dump(exclude_unset=True).items():
        if value is not None and getattr(org, field) != value:
            changes[field] = {"from": getattr(org, field), "to": value}
            setattr(org, field, value)
    if changes:
        log_action(db, "platform.organisation_updated", "organisation", entity_id=org.id, user=admin,
                   organisation_id=org.id, ip_address=get_client_ip(request), changes=changes)
    db.commit()
    db.refresh(org)
    return org
