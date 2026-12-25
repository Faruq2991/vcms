"""
Vehicles — all queries are scoped to the caller's organisation.
Staff+ create/update; managers+ delete.
"""
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import current_member, get_client_ip, require_manager, writes_need_live_plan
from app.core.tenancy import get_owned
from app.database import get_db
from app.models.financials import Financials
from app.models.user import User
from app.models.vehicle import Vehicle, VehicleStatus
from app.models.webhook import WebhookEvent
from app.schemas.vehicle import VehicleCreate, VehicleListOut, VehicleOut, VehicleUpdate
from app.services.audit_service import log_action
from app.services.webhook_service import dispatch_event

router = APIRouter(prefix="/vehicles", tags=["vehicles"], dependencies=[Depends(writes_need_live_plan)])


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("", response_model=List[VehicleListOut])
def list_vehicles(
    status_filter: Optional[VehicleStatus] = Query(None, alias="status"),
    search: Optional[str] = Query(None, max_length=100, description="VIN, client name or BL number"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    user: User = Depends(current_member),
):
    q = db.query(Vehicle).filter(Vehicle.organisation_id == user.organisation_id)
    if status_filter:
        q = q.filter(Vehicle.status == status_filter)
    if search:
        term = f"%{_escape_like(search)}%"
        q = q.filter(
            Vehicle.vin.ilike(term, escape="\\")
            | Vehicle.client_name.ilike(term, escape="\\")
            | Vehicle.bl_number.ilike(term, escape="\\")
        )
    return q.order_by(Vehicle.created_at.desc()).offset(skip).limit(limit).all()


@router.post("", response_model=VehicleOut, status_code=status.HTTP_201_CREATED)
def create_vehicle(
    payload: VehicleCreate, request: Request, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(current_member),
):
    org_id = user.organisation_id
    if db.query(Vehicle).filter(Vehicle.organisation_id == org_id, Vehicle.vin == payload.vin).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="VIN already registered")

    vehicle = Vehicle(organisation_id=org_id, **payload.model_dump())
    db.add(vehicle)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="VIN already registered")
    db.add(Financials(organisation_id=org_id, vehicle_id=vehicle.id))
    log_action(db, "vehicle.created", "vehicle", entity_id=vehicle.id, vehicle_id=vehicle.id,
               user=user, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(vehicle)

    background_tasks.add_task(dispatch_event, org_id, WebhookEvent.VEHICLE_CREATED,
                              {"vehicle_id": vehicle.id, "vin": vehicle.vin, "client_name": vehicle.client_name})
    return vehicle


@router.get("/{vehicle_id}", response_model=VehicleOut)
def get_vehicle(vehicle_id: int, db: Session = Depends(get_db), user: User = Depends(current_member)):
    return get_owned(db, Vehicle, vehicle_id, user, "Vehicle")


@router.patch("/{vehicle_id}", response_model=VehicleOut)
def update_vehicle(
    vehicle_id: int, payload: VehicleUpdate, request: Request, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(current_member),
):
    vehicle = get_owned(db, Vehicle, vehicle_id, user, "Vehicle")

    changes = {}
    for field, value in payload.model_dump(exclude_unset=True).items():
        old = getattr(vehicle, field)
        if old != value:
            changes[field] = {
                "from": old.value if hasattr(old, "value") else (str(old) if old is not None else None),
                "to": value.value if hasattr(value, "value") else (str(value) if value is not None else None),
            }
            setattr(vehicle, field, value)

    if changes:
        log_action(db, "vehicle.updated", "vehicle", entity_id=vehicle.id, vehicle_id=vehicle.id,
                   user=user, changes=changes, ip_address=get_client_ip(request))
        if "status" in changes:
            base = {"vehicle_id": vehicle.id, "vin": vehicle.vin}
            background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.VEHICLE_STATUS_CHANGED,
                                      {**base, "old_status": changes["status"]["from"], "new_status": changes["status"]["to"]})
            if vehicle.status == VehicleStatus.DELIVERED:
                background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.VEHICLE_DELIVERED,
                                          {**base, "client_name": vehicle.client_name})
    db.commit()
    db.refresh(vehicle)
    return vehicle


@router.delete("/{vehicle_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vehicle(
    vehicle_id: int, request: Request,
    db: Session = Depends(get_db), user: User = Depends(require_manager),
):
    vehicle = get_owned(db, Vehicle, vehicle_id, user, "Vehicle")
    log_action(db, "vehicle.deleted", "vehicle", entity_id=vehicle.id, user=user,
               ip_address=get_client_ip(request), changes={"vin": vehicle.vin})
    db.delete(vehicle)
    db.commit()
