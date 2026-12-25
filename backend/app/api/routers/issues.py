"""Issues on a shipment. Anyone who can open the shipment can record and close them."""
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.security import current_member, get_client_ip, writes_need_live_plan
from app.core.tenancy import get_owned
from app.database import get_db
from app.models.issue import Issue
from app.models.shipment import Shipment, ShipmentStage
from app.models.user import User
from app.schemas.issue import IssueClose, IssueIn, IssueOut, IssueUpdate
from app.services.audit_service import log_action
from app.services.issues import check_handler

router = APIRouter(prefix="/shipments/{shipment_id}/issues", tags=["issues"], dependencies=[Depends(writes_need_live_plan)])


def _get_issue(db: Session, shipment_id: int, issue_id: int, user: User) -> Issue:
    get_owned(db, Shipment, shipment_id, user, "Shipment")
    issue = db.query(Issue).filter(Issue.id == issue_id, Issue.shipment_id == shipment_id).with_for_update().first()
    if issue is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Issue not found")
    return issue


def _log(db, request, user, issue: Issue, action: str, **changes) -> None:
    log_action(db, f"issue.{action}", "issue", entity_id=issue.id, shipment_id=issue.shipment_id, user=user,
               ip_address=get_client_ip(request), changes={"type": issue.type.value, **changes})


@router.get("", response_model=List[IssueOut])
def list_issues(shipment_id: int, db: Session = Depends(get_db), user: User = Depends(current_member)):
    """Open ones first, oldest at the top; then closed ones, newest first."""
    issues = get_owned(db, Shipment, shipment_id, user, "Shipment").issues
    still_open = sorted((i for i in issues if i.closed_at is None), key=lambda i: (i.opened_at, i.id))
    return still_open + sorted((i for i in issues if i.closed_at), key=lambda i: (i.closed_at, i.id), reverse=True)


@router.post("", response_model=IssueOut, status_code=status.HTTP_201_CREATED)
def open_issue(shipment_id: int, payload: IssueIn, request: Request,
               db: Session = Depends(get_db), user: User = Depends(current_member)):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    if shipment.stage == ShipmentStage.PICKED_UP:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This shipment is finished. Move it back first.")
    now = datetime.now(timezone.utc)
    if payload.opened_at and payload.opened_at > now:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The start time can't be in the future")
    if payload.handler_id is not None:
        check_handler(db, shipment, payload.handler_id)
    issue = Issue(organisation_id=shipment.organisation_id, shipment_id=shipment.id, type=payload.type, notes=payload.notes,
                  handler_id=payload.handler_id, opened_by_id=user.id, opened_at=payload.opened_at or now)
    db.add(issue)
    db.flush()
    _log(db, request, user, issue, "opened")
    db.commit()
    return issue


@router.patch("/{issue_id}", response_model=IssueOut)
def update_issue(shipment_id: int, issue_id: int, payload: IssueUpdate, request: Request,
                 db: Session = Depends(get_db), user: User = Depends(current_member)):
    issue = _get_issue(db, shipment_id, issue_id, user)
    if issue.closed_at:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This issue is closed. Reopen it to change it.")
    data = payload.model_dump(exclude_unset=True)
    if data.get("type", issue.type) is None:
        data.pop("type")
    if data.get("handler_id") is not None:
        check_handler(db, issue.shipment, data["handler_id"])
    for field, value in data.items():
        setattr(issue, field, value)
    _log(db, request, user, issue, "updated", fields=sorted(data))
    db.commit()
    return issue


@router.post("/{issue_id}/close", response_model=IssueOut)
def close_issue(shipment_id: int, issue_id: int, payload: IssueClose, request: Request,
                db: Session = Depends(get_db), user: User = Depends(current_member)):
    issue = _get_issue(db, shipment_id, issue_id, user)
    if issue.closed_at:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This issue is already closed")
    issue.closed_at, issue.closed_by_id, issue.resolution = datetime.now(timezone.utc), user.id, payload.resolution
    _log(db, request, user, issue, "closed")
    db.commit()
    return issue


@router.post("/{issue_id}/reopen", response_model=IssueOut)
def reopen_issue(shipment_id: int, issue_id: int, request: Request,
                 db: Session = Depends(get_db), user: User = Depends(current_member)):
    """For one closed by mistake or that came back. The clock carries on from when it first began."""
    issue = _get_issue(db, shipment_id, issue_id, user)
    if issue.closed_at is None:
        return issue
    if issue.shipment.stage == ShipmentStage.PICKED_UP:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This shipment is finished. Move it back first.")
    _log(db, request, user, issue, "reopened", resolution=issue.resolution)
    issue.closed_at = issue.closed_by_id = issue.resolution = None
    db.commit()
    return issue
