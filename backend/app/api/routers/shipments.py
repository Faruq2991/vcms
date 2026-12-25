"""
Shipments — vehicles on their own, containers with vehicles and/or other cargo, or both.
All queries are scoped to the caller's organisation. Staff+ create/update; managers+ delete.
"""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.security import current_member, get_client_ip, require_manager, writes_need_live_plan
from app.core.tenancy import get_owned
from app.database import get_db
from app.models.financials import Financials
from app.models.shipment import Container, Shipment, ShipmentStatus, Vehicle
from app.models.user import User
from app.models.webhook import WebhookEvent
from app.reference.ports import PORT_NAMES
from app.schemas.shipment import ContainerOut, ShipmentIn, ShipmentListOut, ShipmentOut, ShipmentUpdate, VehicleOut
from app.services.audit_service import log_action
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


def _apply(shipment: Shipment, data: ShipmentIn) -> None:
    """Match containers by number and cars by VIN, so unchanged ones keep their rows."""
    org_id = shipment.organisation_id
    for field, value in data.model_dump(exclude={"vehicles", "containers"}).items():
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
            f"{v['number']} ({v['size'] or 'size not given'}): " + ", ".join(filter(None, [_plain(v["vehicles"]), v["cargo_description"]]))
            if "number" in v else f"{v['year']} {v['make']} {v['model']} {v['color'] or ''} {v['vin']}".replace("  ", " ")
            for v in value)
    return None if value is None else str(value)


@router.get("", response_model=List[ShipmentListOut])
def list_shipments(
    status_filter: Optional[ShipmentStatus] = Query(None, alias="status"),
    search: Optional[str] = Query(None, max_length=100, description="VIN, make, model, client, BL or container number"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    user: User = Depends(current_member),
):
    q = db.query(Shipment).options(
        selectinload(Shipment.vehicles), selectinload(Shipment.containers)).filter(Shipment.organisation_id == user.organisation_id)
    if status_filter:
        q = q.filter(Shipment.status == status_filter)
    if search and search.strip():
        term = f"%{_escape_like(search.strip())}%"
        like = lambda column: column.ilike(term, escape="\\")
        q = q.filter(
            like(Shipment.client_name) | like(Shipment.bl_number)
            | Shipment.containers.any(like(Container.number) | like(Container.cargo_description))
            | Shipment.vehicles.any(like(Vehicle.vin) | like(Vehicle.make) | like(Vehicle.model))
        )
    return q.order_by(Shipment.created_at.desc(), Shipment.id.desc()).offset(skip).limit(limit).all()


@router.post("", response_model=ShipmentOut, status_code=status.HTTP_201_CREATED)
def create_shipment(
    payload: ShipmentIn, request: Request, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(current_member),
):
    org_id = user.organisation_id
    _check_port(payload.port)
    _check_vins(db, org_id, payload)
    shipment = Shipment(organisation_id=org_id)
    _apply(shipment, payload)
    db.add(shipment)
    try:
        db.flush()
    except IntegrityError:  # the same VIN saved twice at once
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A VIN is already on another shipment")
    db.add(Financials(organisation_id=org_id, shipment_id=shipment.id))
    log_action(db, "shipment.created", "shipment", entity_id=shipment.id, shipment_id=shipment.id,
               user=user, ip_address=get_client_ip(request), changes={"title": shipment.title})
    db.commit()
    db.refresh(shipment)
    background_tasks.add_task(dispatch_event, org_id, WebhookEvent.SHIPMENT_CREATED,
                              {**shipment_ref(shipment), "client_name": shipment.client_name})
    return shipment


@router.get("/{shipment_id}", response_model=ShipmentOut)
def get_shipment(shipment_id: int, db: Session = Depends(get_db), user: User = Depends(current_member)):
    return get_owned(db, Shipment, shipment_id, user, "Shipment")


@router.patch("/{shipment_id}", response_model=ShipmentOut)
def update_shipment(
    shipment_id: int, payload: ShipmentUpdate, request: Request, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(current_member),
):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    before = _snapshot(shipment)
    details = {k: v for k, v in (payload.model_extra or {}).items() if k in ShipmentIn.model_fields}
    changes = {}

    if details:
        try:
            data = ShipmentIn.model_validate({**before, **details})
        except ValidationError as exc:
            raise RequestValidationError([{**e, "loc": ("body", *e["loc"])} for e in exc.errors(include_context=False)])
        if data.port != shipment.port:
            _check_port(data.port)
        _check_vins(db, user.organisation_id, data, shipment.id)
        _apply(shipment, data)
        after = _snapshot(shipment)
        changes = {f: {"from": _plain(before[f]), "to": _plain(after[f])}
                   for f in after if _plain(before[f]) != _plain(after[f])}

    old_status = shipment.status
    if payload.status is not None and payload.status != old_status:
        shipment.status = payload.status
        shipment.status_changed_at = datetime.now(timezone.utc)
        changes["status"] = {"from": old_status.value, "to": payload.status.value}

    if changes:
        only_status = set(changes) == {"status"}
        log_action(db, "shipment.status_changed" if only_status else "shipment.updated", "shipment",
                   entity_id=shipment.id, shipment_id=shipment.id, user=user, changes=changes,
                   ip_address=get_client_ip(request))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A VIN is already on another shipment")
    db.refresh(shipment)

    if "status" in changes:
        ref = shipment_ref(shipment)
        background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.SHIPMENT_STATUS_CHANGED,
                                  {**ref, "old_status": old_status.value, "new_status": shipment.status.value})
        if shipment.status == ShipmentStatus.DELIVERED:
            background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.SHIPMENT_DELIVERED,
                                      {**ref, "client_name": shipment.client_name})
    return shipment


@router.delete("/{shipment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shipment(
    shipment_id: int, request: Request,
    db: Session = Depends(get_db), user: User = Depends(require_manager),
):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    log_action(db, "shipment.deleted", "shipment", entity_id=shipment.id, user=user,
               ip_address=get_client_ip(request),
               changes={"title": shipment.title, "contents": shipment.contents})
    db.delete(shipment)
    db.commit()
