from datetime import datetime
from typing import List, Optional

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.models.issue import IssueType
from app.schemas.document import DocumentOut
from app.schemas.shipment import optional, text


class IssueIn(BaseModel):
    type: IssueType
    notes: optional(text(5000)) = None
    handler_id: Optional[int] = None
    opened_at: Optional[AwareDatetime] = None  # when it really began, if earlier than now


class IssueUpdate(BaseModel):
    """Send only what changes."""
    type: Optional[IssueType] = None
    notes: optional(text(5000)) = None
    handler_id: Optional[int] = None


class IssueClose(BaseModel):
    resolution: text(5000)


class IssueOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    shipment_id: int
    type: IssueType
    notes: Optional[str] = None
    handler_id: Optional[int] = None
    handler_name: Optional[str] = None
    opened_by_name: Optional[str] = None
    opened_at: datetime
    closed_by_name: Optional[str] = None
    closed_at: Optional[datetime] = None
    resolution: Optional[str] = None
    documents: List[DocumentOut] = []
