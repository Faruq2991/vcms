"""
Shipments — vehicles on their own, containers with vehicles and/or other cargo, or both.
Staff work on the shipments assigned to them; owners and managers see all, assign and delete.
"""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import case, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.dates import today
from app.core.security import current_member, get_client_ip, require_manager, writes_need_live_plan
from app.core.tenancy import get_owned, visible_shipments
from app.database import db_session
from app.models.financials import Financials
from app.models.issue import Issue
from app.models.shipment import PAAR_STEPS, STAGES, Container, PaarStatus, Shipment, ShipmentStage, StageChange, Vehicle, needs_paar
from app.models.user import User, UserRole
from app.models.webhook import WebhookEvent
from app.reference.ports import PORT_NAMES
from app.schemas.shipment import (
    FUTURE_ARRIVAL, ONE_JOB, PAAR_FIRST, AssignIn, ContainerOut, PaarIn, ShipmentBatch, ShipmentCreate, ShipmentIn, ShipmentListOut, ShipmentOut,
    ShipmentUpdate, StageIn, VehicleOut, mixes_jobs,
)
from app.services.audit_service import log_action
from app.services.file_service import remove_files
from app.services.issues import refresh_handlers
from app.services.webhook_service import dispatch_event, shipment_ref

router = APIRouter(prefix="/shipments", tags=["shipments"], dependencies=[Depends(writes_need_live_plan)])


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _check_port(port: str) -> None:
    if port not in PORT_NAMES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose a port from the list")


def _check_vins(db: Session, org_id: int, data: ShipmentIn, shipment_id: Optional[int] = None) -> None:
    taken = db.query(Vehicle.vin).filter(
        Vehicle.organisation_id == org_id, Vehicle.vin.in_([v.vin for v in data.all_vehicles]),
        Vehicle.shipment_id != (shipment_id or 0)).first()
    if taken:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"VIN {taken.vin} is already on another shipment")


def _check_assignee(db: Session, org_id: int, user_id: int) -> User:
    member = db.query(User).filter(User.id == user_id, User.organisation_id == org_id, User.is_active.is_(True)).first()
    if member is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose an active member of your team")
    return member


def _apply(shipment: Shipment, data: ShipmentIn) -> None:
    """Match containers by number and cars by VIN, so unchanged ones keep their rows."""
    org_id = shipment.organisation_id
    for field, value in data.model_dump(include=set(ShipmentIn.model_fields) - {"vehicles", "containers"}).items():
        setattr(shipment, field, value)
    old_cars = {v.vin: v for v in shipment.vehicles}
    old_boxes = {c.number: c for c in shipment.containers}

    def car(v, box=None) -> Vehicle:
        row = old_cars.get(v.vin) or Vehicle(organisation_id=org_id, vin=v.vin)
        row.make, row.model, row.year, row.color, row.container = v.make, v.model, v.year, v.color, box
        return row

    cars, boxes = [car(v) for v in data.vehicles], []
    for c in data.containers:
        box = old_boxes.get(c.number) or Container(organisation_id=org_id, number=c.number)
        box.size, box.cargo_description = c.size, c.cargo_description
        box.free_days, box.free_days_start = c.free_days, c.free_days_start
        boxes.append(box)
        cars += [car(v, box) for v in c.vehicles]
    shipment.containers = boxes
    shipment.vehicles = cars


def _snapshot(shipment: Shipment) -> dict:
    data = {f: getattr(shipment, f) for f in ShipmentIn.model_fields if f not in ("vehicles", "containers")}
    data["vehicles"] = [VehicleOut.model_validate(v).model_dump() for v in shipment.loose_vehicles]
    data["containers"] = [ContainerOut.model_validate(c).model_dump() for c in shipment.containers]
    return data


def _plain(value):
    """Readable text for the audit log."""
    if isinstance(value, list):
        return "; ".join(
            f"{v['number']} ({v['size'] or 'size not given'}): " + ", ".join(filter(None, [_plain(v["vehicles"]), v["cargo_description"],
                                                                                      v["free_days_start"] and f"{v['free_days']} free days from {v['free_days_start']}"]))
            if "number" in v else f"{v['year']} {v['make']} {v['model']} {v['color'] or ''} {v['vin']}".replace("  ", " ")
            for v in value)
    return None if value is None else str(value)


@router.get("", response_model=List[ShipmentListOut])
def list_shipments(
    stage: Optional[ShipmentStage] = None,
    stuck: bool = Query(False, description="Only shipments that are stuck, late, or waiting too long for a PAAR. Landed cargo first, longest in its stage first"),
    issues: bool = Query(False, description="Only shipments with an open issue"),
    assigned_to: Optional[int] = Query(None, description="A team member's id, or 0 for shipments assigned to nobody"),
    search: Optional[str] = Query(None, max_length=100, description="VIN, make, model, client, BL or container number"),
    client: Optional[str] = Query(None, max_length=255, description="Only this client's shipments: the whole name, in any case"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = db_session,
    user: User = Depends(current_member),
):
    q = db.query(Shipment).options(
        selectinload(Shipment.vehicles), selectinload(Shipment.containers),
        selectinload(Shipment.issues), selectinload(Shipment.documents), joinedload(Shipment.assigned_to)).filter(visible_shipments(user))
    if stage:
        q = q.filter(Shipment.stage == stage)
    if issues:
        q = q.filter(Shipment.issues.any(Issue.closed_at.is_(None)))
    if assigned_to is not None:
        q = q.filter(Shipment.assigned_to_id == (assigned_to or None))
    if stuck:
        q = q.filter(Shipment.stuck_filter())
    if client and client.strip():
        q = q.filter(func.lower(Shipment.client_name) == func.lower(client.strip()))
    if search and search.strip():
        term = f"%{_escape_like(search.strip())}%"
        like = lambda column: column.ilike(term, escape="\\")
        q = q.filter(
            like(Shipment.client_name) | like(Shipment.bl_number)
            | Shipment.containers.any(like(Container.number) | like(Container.cargo_description))
            | Shipment.vehicles.any(like(Vehicle.vin) | like(Vehicle.make) | like(Vehicle.model))
        )
    at_sea = case((Shipment.stage == ShipmentStage.IN_TRANSIT, 1), else_=0)
    order = (at_sea, Shipment.stage_changed_at, Shipment.id) if stuck else (Shipment.created_at.desc(), Shipment.id.desc())
    return q.order_by(*order).offset(skip).limit(limit).all()


def _create(db: Session, payloads: List[ShipmentCreate], user: User, request: Request, background_tasks: BackgroundTasks) -> List[Shipment]:
    """One transaction: every shipment is saved, or none is."""
    org_id, now, added = user.organisation_id, datetime.now(timezone.utc), []
    for payload in payloads:
        _check_port(payload.port)
        _check_vins(db, org_id, payload)
        if user.role == UserRole.STAFF:
            assignee = user.id  # otherwise they couldn't see what they just added
        else:
            assignee = _check_assignee(db, org_id, payload.assigned_to_id).id if payload.assigned_to_id else None
        shipment = Shipment(organisation_id=org_id, assigned_to_id=assignee, stage=payload.stage, stage_changed_at=now,
                            paar_status=payload.paar_status, paar_changed_at=now if payload.paar_status else None)
        moves = [payload.stage.value]
        if payload.paar_status not in (None, PaarStatus.NOT_APPLIED):
            moves.insert(0, f"paar_{payload.paar_status.value}")
        shipment.history = [StageChange(organisation_id=org_id, to_stage=m, changed_by_id=user.id, changed_at=now) for m in moves]
        _apply(shipment, payload)
        added.append(shipment)
    db.add_all(added)
    try:
        db.flush()
    except IntegrityError:  # the same VIN saved twice at once
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A VIN is already on another shipment")
    for shipment in added:
        db.add(Financials(organisation_id=org_id, shipment_id=shipment.id))
        log_action(db, "shipment.created", "shipment", entity_id=shipment.id, shipment_id=shipment.id,
                   user=user, ip_address=get_client_ip(request), changes={"title": shipment.title})
    db.commit()
    for shipment in added:
        db.refresh(shipment)
        background_tasks.add_task(dispatch_event, org_id, WebhookEvent.SHIPMENT_CREATED,
                                  {**shipment_ref(shipment), "client_name": shipment.client_name})
    return added


@router.post("", response_model=ShipmentOut, status_code=status.HTTP_201_CREATED)
def create_shipment(
    payload: ShipmentCreate, request: Request, background_tasks: BackgroundTasks,
    db: Session = db_session, user: User = Depends(current_member),
):
    return _create(db, [payload], user, request, background_tasks)[0]


@router.post("/batch", response_model=List[ShipmentOut], status_code=status.HTTP_201_CREATED)
def create_shipments(
    payload: ShipmentBatch, request: Request, background_tasks: BackgroundTasks,
    db: Session = db_session, user: User = Depends(current_member),
):
    """Several jobs from one form. All are saved, or none."""
    return _create(db, payload.shipments, user, request, background_tasks)


@router.get("/{shipment_id}", response_model=ShipmentOut)
def get_shipment(shipment_id: int, db: Session = db_session, user: User = Depends(current_member)):
    return get_owned(db, Shipment, shipment_id, user, "Shipment")


@router.patch("/{shipment_id}", response_model=ShipmentOut)
def update_shipment(
    shipment_id: int, payload: ShipmentUpdate, request: Request, background_tasks: BackgroundTasks,
    db: Session = db_session, user: User = Depends(current_member),
):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    before = _snapshot(shipment)
    details = {k: v for k, v in (payload.model_extra or {}).items() if k in ShipmentIn.model_fields}
    changes = {}
    if "stage" in (payload.model_extra or {}):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Use the stage endpoint to move a shipment")

    if details:
        try:
            data = ShipmentIn.model_validate({**before, **details})
        except ValidationError as exc:
            raise RequestValidationError([{**e, "loc": ("body", *e["loc"])} for e in exc.errors(include_context=False)])
        if (shipment.stage != ShipmentStage.IN_TRANSIT and data.arrival_date != shipment.arrival_date
                and data.arrival_date and data.arrival_date > today()):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=FUTURE_ARRIVAL)
        # Jobs saved before this rule may still hold a mix. They can be edited, but not made more mixed.
        loose = {v.vin for v in shipment.loose_vehicles}
        if mixes_jobs(len(data.vehicles), len(data.containers)) and not (
                mixes_jobs(len(loose), len(shipment.containers)) and {v.vin for v in data.vehicles} <= loose):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=ONE_JOB)
        if data.containers and not shipment.containers and needs_paar(shipment.stage):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail=f"{PAAR_FIRST}, and this container has none yet. Move the shipment back to Arrived, then add the container.")
        if data.port != shipment.port:
            _check_port(data.port)
        _check_vins(db, user.organisation_id, data, shipment.id)
        _apply(shipment, data)
        if not data.containers:  # PAAR applies only to containers
            shipment.paar_status = shipment.paar_changed_at = None
        elif shipment.paar_status is None:
            shipment.paar_status, shipment.paar_changed_at = PaarStatus.NOT_APPLIED, datetime.now(timezone.utc)
        after = _snapshot(shipment)
        changes = {f: {"from": _plain(before[f]), "to": _plain(after[f])}
                   for f in after if _plain(before[f]) != _plain(after[f])}

    if changes:
        log_action(db, "shipment.updated", "shipment", entity_id=shipment.id, shipment_id=shipment.id,
                   user=user, changes=changes, ip_address=get_client_ip(request))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A VIN is already on another shipment")
    db.refresh(shipment)
    return shipment


@router.post("/{shipment_id}/stage", response_model=ShipmentOut)
def move_stage(
    shipment_id: int, payload: StageIn, request: Request, background_tasks: BackgroundTasks,
    db: Session = db_session, user: User = Depends(current_member),
):
    """Move to any later stage, or back with a reason. Every move is kept in the shipment's history."""
    get_owned(db, Shipment, shipment_id, user, "Shipment")
    # Hold the row so two people moving it at once are recorded one after the other.
    shipment = db.query(Shipment).filter(Shipment.id == shipment_id).populate_existing().with_for_update().one()
    old, new = shipment.stage, payload.stage
    if new == old:
        return shipment
    if STAGES.index(new) < STAGES.index(old) and not payload.reason:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Give a reason for moving the shipment back")

    if shipment.containers and STAGES.index(new) > STAGES.index(old) and needs_paar(new) and shipment.paar_status != PaarStatus.APPROVED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=PAAR_FIRST)
    if new == ShipmentStage.PICKED_UP and shipment.open_issues:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Close the open issues before marking it picked up")

    before = shipment.arrival_date
    if old == ShipmentStage.IN_TRANSIT:
        landed = payload.arrival_date or today()
        if landed > today():
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The day it arrived can't be in the future")
        shipment.arrival_date = landed
    elif new == ShipmentStage.IN_TRANSIT:
        shipment.arrival_date = None  # it held the day it landed; the expected day has to be entered again

    shipment.stage, shipment.stage_changed_at = new, datetime.now(timezone.utc)
    db.add(StageChange(organisation_id=shipment.organisation_id, shipment_id=shipment.id, from_stage=old.value, to_stage=new.value,
                       reason=payload.reason, changed_by_id=user.id, changed_at=shipment.stage_changed_at))
    log_action(db, "shipment.stage_changed", "shipment", entity_id=shipment.id, shipment_id=shipment.id, user=user,
               ip_address=get_client_ip(request),
               changes={"stage": {"from": old.value, "to": new.value}, **({"reason": payload.reason} if payload.reason else {}),
                        **({"arrival_date": {"from": _plain(before), "to": _plain(shipment.arrival_date)}} if before != shipment.arrival_date else {})})
    db.commit()
    db.refresh(shipment)

    ref = shipment_ref(shipment)
    background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.SHIPMENT_STAGE_CHANGED,
                              {**ref, "old_stage": old.value, "new_stage": new.value, "reason": payload.reason})
    if new == ShipmentStage.PICKED_UP:
        background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.SHIPMENT_PICKED_UP,
                                  {**ref, "client_name": shipment.client_name})
    return shipment


@router.post("/{shipment_id}/paar", response_model=ShipmentOut)
def move_paar(
    shipment_id: int, payload: PaarIn, request: Request, background_tasks: BackgroundTasks,
    db: Session = db_session, user: User = Depends(current_member),
):
    """
    The PAAR of a shipment with containers: applied for, then approved. The ship may still be at sea.
    It can't be taken back once duty is paid.
    """
    get_owned(db, Shipment, shipment_id, user, "Shipment")
    shipment = db.query(Shipment).filter(Shipment.id == shipment_id).populate_existing().with_for_update().one()
    if not shipment.containers:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="PAAR applies only to containers")
    old, new = shipment.paar_status or PaarStatus.NOT_APPLIED, payload.status
    if PAAR_STEPS.index(new) < PAAR_STEPS.index(old) and not payload.reason:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Give a reason for moving the PAAR back")
    if new == old:
        return shipment
    if new == PaarStatus.APPROVED and old == PaarStatus.NOT_APPLIED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Mark the PAAR as applied for first")
    if old == PaarStatus.APPROVED and needs_paar(shipment.stage):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Duty was paid on this PAAR. Move the shipment back to Arrived first")

    shipment.paar_status, shipment.paar_changed_at = new, datetime.now(timezone.utc)
    shipment.paar_number = payload.number or shipment.paar_number
    db.add(StageChange(organisation_id=shipment.organisation_id, shipment_id=shipment.id, from_stage=f"paar_{old.value}", to_stage=f"paar_{new.value}",
                       reason=payload.reason, changed_by_id=user.id, changed_at=shipment.paar_changed_at))
    log_action(db, "shipment.paar_changed", "shipment", entity_id=shipment.id, shipment_id=shipment.id, user=user,
               ip_address=get_client_ip(request),
               changes={"paar_status": {"from": old.value, "to": new.value}, **({"number": payload.number} if payload.number else {}),
                        **({"reason": payload.reason} if payload.reason else {})})
    db.commit()
    db.refresh(shipment)
    background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.SHIPMENT_PAAR_CHANGED,
                              {**shipment_ref(shipment), "old_status": old.value, "new_status": new.value, "reason": payload.reason})
    return shipment


@router.put("/{shipment_id}/assignee", response_model=ShipmentOut)
def assign_shipment(
    shipment_id: int, payload: AssignIn, request: Request,
    db: Session = db_session, user: User = Depends(require_manager),
):
    """Give the job to someone. A staff member who had it stops seeing it immediately."""
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    member = _check_assignee(db, user.organisation_id, payload.user_id) if payload.user_id is not None else None
    before = shipment.assigned_to_name
    if shipment.assigned_to_id != payload.user_id:
        shipment.assigned_to_id = payload.user_id
        log_action(db, "shipment.assigned", "shipment", entity_id=shipment.id, shipment_id=shipment.id, user=user,
                   ip_address=get_client_ip(request),
                   changes={"assigned_to": {"from": before, "to": member.full_name if member else None}})
        refresh_handlers(db, user.organisation_id)
        db.commit()
        db.refresh(shipment)
    return shipment


@router.delete("/{shipment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shipment(
    shipment_id: int, request: Request,
    db: Session = db_session, user: User = Depends(require_manager),
):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    log_action(db, "shipment.deleted", "shipment", entity_id=shipment.id, user=user,
               ip_address=get_client_ip(request),
               changes={"title": shipment.title, "contents": shipment.contents})
    papers = [d.file_path for d in shipment.documents]
    db.delete(shipment)
    db.commit()
    remove_files(papers)
