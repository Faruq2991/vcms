from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, HttpUrl

from app.models.webhook import WebhookEvent


class WebhookCreate(BaseModel):
    name: str
    url: str
    secret: str
    events: List[WebhookEvent]


class WebhookUpdate(BaseModel):
    name: Optional[str] = None
    url: Optional[str] = None
    events: Optional[List[WebhookEvent]] = None
    is_active: Optional[bool] = None


class WebhookOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    url: str
    events: List[str]
    is_active: bool
    created_at: datetime
    # secret is NEVER returned in responses
