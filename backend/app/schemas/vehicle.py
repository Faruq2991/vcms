from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, field_validator

from app.models.vehicle import VehicleStatus


class VehicleBase(BaseModel):
    vin: str
    make: str
    model: str
    year: int
    color: Optional[str] = None
    port: str
    terminal: Optional[str] = None
    bl_number: Optional[str] = None
    container_number: Optional[str] = None
    arrival_date: Optional[datetime] = None
    expected_delivery: Optional[datetime] = None
    client_name: str
    client_phone: Optional[str] = None
    client_email: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("vin")
    @classmethod
    def vin_format(cls, v: str) -> str:
        v = v.strip().upper()
        if len(v) != 17:
            raise ValueError("VIN must be exactly 17 characters")
        return v

    @field_validator("year")
    @classmethod
    def year_range(cls, v: int) -> int:
        if v < 1900 or v > 2100:
            raise ValueError("Year out of range")
        return v


class VehicleCreate(VehicleBase):
    pass


class VehicleUpdate(BaseModel):
    make: Optional[str] = None
    model: Optional[str] = None
    color: Optional[str] = None
    port: Optional[str] = None
    terminal: Optional[str] = None
    bl_number: Optional[str] = None
    container_number: Optional[str] = None
    arrival_date: Optional[datetime] = None
    expected_delivery: Optional[datetime] = None
    status: Optional[VehicleStatus] = None
    client_name: Optional[str] = None
    client_phone: Optional[str] = None
    client_email: Optional[str] = None
    notes: Optional[str] = None


class VehicleOut(VehicleBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: VehicleStatus
    created_at: datetime
    updated_at: datetime


class VehicleListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    vin: str
    make: str
    model: str
    year: int
    status: VehicleStatus
    client_name: str
    port: str
    arrival_date: Optional[datetime] = None
    created_at: datetime
