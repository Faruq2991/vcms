from datetime import datetime
from decimal import Decimal
from typing import Annotated, List, Optional

from pydantic import BaseModel, ConfigDict, Field


Cost = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]


class FinancialsUpdate(BaseModel):
    """Send only the costs that changed."""
    customs_duty: Cost = Decimal(0)
    clearing_fee: Cost = Decimal(0)
    port_charges: Cost = Decimal(0)
    transport_fee: Cost = Decimal(0)
    other_charges: Cost = Decimal(0)
    notes: Optional[str] = Field(default=None, max_length=2000)


class PaymentIn(BaseModel):
    amount: Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
    payment_method: Optional[str] = Field(default=None, max_length=50)
    reference: Optional[str] = Field(default=None, max_length=255)
    notes: Optional[str] = Field(default=None, max_length=2000)
    paid_at: Optional[datetime] = None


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
    voided_at: Optional[datetime] = None


class FinancialsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    shipment_id: int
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
        paid = sum((p.amount for p in obj.payments if p.voided_at is None), Decimal(0))
        data = {
            "id": obj.id,
            "shipment_id": obj.shipment_id,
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
