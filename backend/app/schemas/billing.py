from datetime import datetime
from decimal import Decimal
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text50 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Feature = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]


class PlanIn(BaseModel):
    name: Text50
    description: str = Field(default="", max_length=255)
    price_ngn: Money
    seat_limit: int = Field(ge=1, le=1000)
    features: List[Feature] = Field(default_factory=list, max_length=12)
    is_published: bool = False


class PlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    price_ngn: float
    seat_limit: int
    features: List[str]
    is_published: bool


class PlanAdminOut(PlanOut):
    organisations: int


class PaymentIn(BaseModel):
    plan_id: int
    months: int = Field(ge=1, le=36)
    amount_ngn: Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
    method: Literal["bank_transfer", "cash", "card", "other"] = "bank_transfer"
    reference: Optional[str] = Field(default=None, max_length=255)


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    plan_name: str
    months: int
    amount_ngn: float
    method: str
    reference: Optional[str] = None
    paid_at: datetime
    period_start: datetime
    period_end: datetime
    voided_at: Optional[datetime] = None


class ExtendTrialIn(BaseModel):
    days: int = Field(ge=1, le=90)


class OrganisationUpdate(BaseModel):
    is_active: Optional[bool] = None
    extra_seats: Optional[int] = Field(default=None, ge=0, le=1000)
    plan_id: Optional[int] = None


class UpgradeRequestIn(BaseModel):
    plan_id: int
    months: int = Field(default=1, ge=1, le=36)
    note: Optional[str] = Field(default=None, max_length=500)


class UpgradeRequestOut(BaseModel):
    id: int
    organisation_id: int
    organisation_name: str
    plan_id: int
    plan_name: str
    months: int
    note: Optional[str] = None
    requested_by: Optional[str] = None
    status: str
    created_at: datetime


class PlatformSettings(BaseModel):
    payment_instructions: str = Field(default="", max_length=2000)
    support_contact: str = Field(default="", max_length=255)
