from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict

from app.models.document import DocumentType


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    shipment_id: int
    issue_id: Optional[int] = None
    doc_type: DocumentType
    filename: str
    mime_type: Optional[str] = None
    file_size_bytes: Optional[int] = None
    notes: Optional[str] = None
    created_at: datetime
