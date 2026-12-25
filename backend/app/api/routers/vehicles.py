"""
Vehicles router — full CRUD plus status transitions.
All state changes are recorded in the audit log.
"""
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.core.security import get_client_ip, get_current_user, require_staff_or_admin
from app.database import get_db
from app.models.financials import Financials
from app.models.vehicle import Vehicle, VehicleStatus
from app.models.user import User
from app.schemas.vehicle import VehicleCreate, VehicleListOut, VehicleOut, VehicleUpdate
from app.services.audit_service import log_action
from app.services.webhook_service import dispatch_event
from app.models.webhook import WebhookEvent

router = APIRouter(prefix="/vehicles", tags=["vehicles"])


@router.get("", response_model=List[VehicleListOut])
def list_vehicles(
    status: Optional[VehicleStatus] = Query(None),
    search: Optional[str] = Query(None, description="Search by VIN, client name, or BL number"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    q = db.query(Vehicle)
    if status:
        q = q.filter(Vehicle.status == status)
    if search:
        term = f"%{search}%"
        q = q.filter(
            Vehicle.vin.ilike(term)
            | Vehicle.client_name.ilike(term)
            | Vehicle.bl_number.ilike(term)
        )
    return q.order_by(Vehicle.created_at.desc()).offset(skip).limit(limit).all()


@router.post("", response_model=VehicleOut, status_code=status.HTTP_201_CREATED)
def create_vehicle(
    payload: VehicleCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    existing = db.query(Vehicle).filter(Vehicle.vin == payload.vin).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="VIN already registered")

    vehicle = Vehicle(**payload.model_dump())
    db.add(vehicle)
    db.flush()  # get vehicle.id before creating financials

    # Auto-create empty financials record
    financials = Financials(vehicle_id=vehicle.id)
    db.add(financials)

    log_action(
        db, "vehicle.created", "vehicle",
        entity_id=vehicle.id, vehicle_id=vehicle.id,
        user=current_user, ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(vehicle)

    background_tasks.add_task(
        dispatch_event, db, WebhookEvent.VEHICLE_CREATED,
        {"vehicle_id": vehicle.id, "vin": vehicle.vin, "client_name": vehicle.client_name}
    )

    return vehicle


@router.get("/{vehicle_id}", response_model=VehicleOut)
def get_vehicle(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found")
    return vehicle


@router.patch("/{vehicle_id}", response_model=VehicleOut)
def update_vehicle(
    vehicle_id: int,
    payload: VehicleUpdate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found")

    changes = {}
    for field, value in payload.model_dump(exclude_unset=True).items():
        old_value = getattr(vehicle, field)
        if old_value != value:
            changes[field] = {"from": str(old_value) if old_value else None, "to": str(value) if value else None}
            setattr(vehicle, field, value)

    if changes:
        log_action(
            db, "vehicle.updated", "vehicle",
            entity_id=vehicle.id, vehicle_id=vehicle.id,
            user=current_user, changes=changes, ip_address=get_client_ip(request),
        )

        if "status" in changes:
            background_tasks.add_task(
                dispatch_event, db, WebhookEvent.VEHICLE_STATUS_CHANGED,
                {"vehicle_id": vehicle.id, "vin": vehicle.vin,
                 "old_status": changes["status"]["from"],
                 "new_status": changes["status"]["to"]}
            )
            if payload.status == VehicleStatus.DELIVERED:
                background_tasks.add_task(
                    dispatch_event, db, WebhookEvent.VEHICLE_DELIVERED,
                    {"vehicle_id": vehicle.id, "vin": vehicle.vin, "client_name": vehicle.client_name}
                )

    db.commit()
    db.refresh(vehicle)
    return vehicle


@router.delete("/{vehicle_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vehicle(
    vehicle_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    from app.models.user import UserRole
    if current_user.role != UserRole.ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only admins can delete vehicles")

    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found")

    log_action(
        db, "vehicle.deleted", "vehicle",
        entity_id=vehicle.id, vehicle_id=vehicle.id,
        user=current_user, ip_address=get_client_ip(request),
        changes={"vin": vehicle.vin}
    )
    db.delete(vehicle)
    db.commit()
