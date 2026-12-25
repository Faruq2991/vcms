from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, field_validator


class FinancialsUpdate(BaseModel):
    customs_duty: Optional[Decimal] = None
    clearing_fee: Optional[Decimal] = None
    port_charges: Optional[Decimal] = None
    transport_fee: Optional[Decimal] = None
    other_charges: Optional[Decimal] = None
    currency: Optional[str] = None
    notes: Optional[str] = None


class PaymentIn(BaseModel):
    amount: Decimal
    currency: str = "NGN"
    payment_method: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: Optional[datetime] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v: Decimal) -> Decimal:
        if v <= 0:
            raise ValueError("Payment amount must be positive")
        return v


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    amount: Decimal
    currency: str
    payment_method: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: datetime
    created_at: datetime


class FinancialsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    vehicle_id: int
    customs_duty: Decimal
    clearing_fee: Decimal
    port_charges: Decimal
    transport_fee: Decimal
    other_charges: Decimal
    total_cost: Decimal   # computed property
    amount_paid: Decimal  # computed property
    balance: Decimal      # computed property
    currency: str
    notes: Optional[str] = None
    payments: List[PaymentOut] = []
    updated_at: datetime

    @classmethod
    def from_orm_with_computed(cls, obj) -> "FinancialsOut":
        total = sum([
            obj.customs_duty or 0,
            obj.clearing_fee or 0,
            obj.port_charges or 0,
            obj.transport_fee or 0,
            obj.other_charges or 0,
        ])
        paid = sum(p.amount for p in obj.payments) if obj.payments else Decimal(0)
        data = {
            "id": obj.id,
            "vehicle_id": obj.vehicle_id,
            "customs_duty": obj.customs_duty or 0,
            "clearing_fee": obj.clearing_fee or 0,
            "port_charges": obj.port_charges or 0,
            "transport_fee": obj.transport_fee or 0,
            "other_charges": obj.other_charges or 0,
            "total_cost": total,
            "amount_paid": paid,
            "balance": total - paid,
            "currency": obj.currency,
            "notes": obj.notes,
            "payments": obj.payments,
            "updated_at": obj.updated_at,
        }
        return cls.model_validate(data)
