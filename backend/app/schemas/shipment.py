import re
from datetime import date, datetime
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator

from app.core.dates import today
from app.models.document import DocumentType
from app.models.issue import IssueType
from app.models.shipment import PaarStatus, ShipmentStage, needs_paar

MAX_ITEMS = 50
MAX_JOBS = 20  # saved together
ONE_JOB = "A vehicle that came on its own is a separate job. Save it by itself, not with a container or another vehicle"
PAAR_FIRST = "The PAAR must be approved before duty can be paid"
FUTURE_ARRIVAL = "It has arrived, so the arrival date can't be in the future. Choose In transit if it is still on its way"
MAX_VEHICLES_PER_CONTAINER = 10  # four is the usual limit; racked containers can carry a few more


def _blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


def text(max_length: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)]


def optional(t):
    """Optional field where an empty form box counts as "not given"."""
    return Annotated[Optional[t], BeforeValidator(_blank_to_none)]


class VehicleIn(BaseModel):
    vin: str
    make: text(100)
    model: text(100)
    year: int = Field(ge=1900, le=2100)
    color: optional(text(50)) = None

    @field_validator("vin")
    @classmethod
    def vin_format(cls, v: str) -> str:
        v = v.strip().upper()
        if not re.fullmatch(r"[A-HJ-NPR-Z0-9]{17}", v):
            raise ValueError("VIN must be 17 letters and numbers, and never contains I, O or Q")
        return v


class VehicleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    vin: str
    make: str
    model: str
    year: int
    color: Optional[str] = None


class ContainerIn(BaseModel):
    number: str
    size: optional(Literal["20ft", "40ft", "40ft HC", "45ft"]) = None
    cargo_description: optional(text(2000)) = None
    vehicles: List[VehicleIn] = Field(default_factory=list, max_length=MAX_VEHICLES_PER_CONTAINER)
    free_days: optional(Annotated[int, Field(ge=0, le=365)]) = None
    free_days_start: optional(date) = None

    @field_validator("number")
    @classmethod
    def number_format(cls, v: str) -> str:
        v = re.sub(r"[\s\-/]", "", v).upper()
        if not re.fullmatch(r"[A-Z]{4}\d{7}", v):
            raise ValueError("Container number must be 4 letters and 7 numbers, for example MSCU1234566")
        return v

    @model_validator(mode="after")
    def not_empty(self):
        if not self.vehicles and not self.cargo_description:
            raise ValueError(f"Say what is in container {self.number}: add a vehicle or describe the cargo")
        if (self.free_days is None) != (self.free_days_start is None):
            raise ValueError(f"For container {self.number}, enter both the free days and the day they start")
        return self


class ContainerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: str
    size: Optional[str] = None
    cargo_description: Optional[str] = None
    vehicles: List[VehicleOut] = []
    free_days: Optional[int] = None
    free_days_start: Optional[date] = None
    last_free_day: Optional[date] = None
    days_left: Optional[int] = None


class ShipmentIn(BaseModel):
    """`vehicles` are cars that came on their own; cars inside a container go under that container."""
    port: text(100)
    terminal: optional(text(100)) = None
    bl_number: optional(text(100)) = None
    arrival_date: optional(date) = None
    expected_delivery: optional(date) = None
    paar_number: optional(text(50)) = None
    vehicles: List[VehicleIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    containers: List[ContainerIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    client_name: text(255)
    client_phone: optional(text(30)) = None
    client_email: optional(EmailStr) = None
    notes: optional(text(5000)) = None

    @property
    def all_vehicles(self) -> List[VehicleIn]:
        return self.vehicles + [v for c in self.containers for v in c.vehicles]

    @model_validator(mode="after")
    def has_contents_without_repeats(self):
        if not self.vehicles and not self.containers:
            raise ValueError("Add at least one vehicle or container")
        vins = [v.vin for v in self.all_vehicles]
        numbers = [c.number for c in self.containers]
        if len(set(vins)) != len(vins):
            raise ValueError("The same VIN is entered twice")
        if len(set(numbers)) != len(numbers):
            raise ValueError("The same container number is entered twice")
        if not self.containers:
            self.paar_number = None  # PAAR applies only to containers
        return self


def mixes_jobs(loose_vehicles: int, containers: int) -> bool:
    """
    One bill of lading is one job. A RoRo vehicle lands, clears and leaves on its own, so it never
    shares a job with a container or another RoRo vehicle. Containers may share one.
    """
    return loose_vehicles > 1 or (loose_vehicles == 1 and containers > 0)


class ShipmentCreate(ShipmentIn):
    """`stage` is where the job already stands. `paar_status` is for containers only."""
    stage: ShipmentStage = ShipmentStage.IN_TRANSIT
    paar_status: optional(PaarStatus) = None
    assigned_to_id: Optional[int] = None  # owners and managers only; staff always get their own

    @model_validator(mode="after")
    def one_job(self):
        if mixes_jobs(len(self.vehicles), len(self.containers)):
            raise ValueError(ONE_JOB)
        return self

    @model_validator(mode="after")
    def stage_fits(self):
        if not self.containers:
            if self.paar_status is not None:
                raise ValueError("PAAR applies only to containers")
        elif self.paar_status is None:  # being past duty means it was approved
            self.paar_status = PaarStatus.APPROVED if needs_paar(self.stage) else PaarStatus.NOT_APPLIED
        elif needs_paar(self.stage) and self.paar_status != PaarStatus.APPROVED:
            raise ValueError(PAAR_FIRST)
        if self.stage != ShipmentStage.IN_TRANSIT and self.arrival_date and self.arrival_date > today():
            raise ValueError(FUTURE_ARRIVAL)
        return self


class ShipmentBatch(BaseModel):
    """Several jobs added from one form, for example a RoRo car and a container for the same client. All are saved, or none."""
    shipments: List[ShipmentCreate] = Field(min_length=1, max_length=MAX_JOBS)

    @model_validator(mode="after")
    def no_repeated_vins(self):
        vins = [v.vin for s in self.shipments for v in s.all_vehicles]
        if len(set(vins)) != len(vins):
            raise ValueError("The same VIN is entered twice")
        return self


class StageIn(BaseModel):
    stage: ShipmentStage
    reason: optional(text(500)) = None  # required when moving back
    arrival_date: optional(date) = None  # the day it landed, when leaving "in transit". Today if not given


class PaarIn(BaseModel):
    status: PaarStatus
    number: optional(text(50)) = None
    reason: optional(text(500)) = None  # required when moving back


class AssignIn(BaseModel):
    user_id: Optional[int]  # null leaves it unassigned


class StageChangeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    from_stage: Optional[str] = None
    to_stage: str
    reason: Optional[str] = None
    by: Optional[str] = None
    changed_at: datetime


class ShipmentUpdate(BaseModel):
    """
    Send only what changes. `vehicles` and `containers`, when sent, are the complete new lists.
    The combined result is checked with the same rules as a new shipment.
    To change the stage, use POST /shipments/{id}/stage.
    """
    model_config = ConfigDict(extra="allow")


class OpenIssueOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    type: IssueType
    opened_at: datetime


class ShipmentListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    contents: str
    stage: ShipmentStage
    stage_changed_at: datetime
    is_stuck: bool
    stuck_on: List[Literal["stage", "late", "paar"]] = []
    paar_status: Optional[PaarStatus] = None
    paar_changed_at: Optional[datetime] = None
    assigned_to_id: Optional[int] = None
    assigned_to_name: Optional[str] = None
    open_issues: List[OpenIssueOut] = []
    days_left: Optional[int] = None
    demurrage: Optional[Literal["over", "soon", "ok"]] = None
    missing_documents: List[DocumentType] = []
    client_name: str
    port: str
    terminal: Optional[str] = None
    bl_number: Optional[str] = None
    arrival_date: Optional[date] = None
    created_at: datetime


class ShipmentOut(ShipmentListOut):
    expected_delivery: Optional[date] = None
    loose_vehicles: List[VehicleOut] = Field(default=[], serialization_alias="vehicles")
    containers: List[ContainerOut] = []
    paar_number: Optional[str] = None
    history: List[StageChangeOut] = []
    client_phone: Optional[str] = None
    client_email: Optional[str] = None
    notes: Optional[str] = None
    updated_at: datetime
