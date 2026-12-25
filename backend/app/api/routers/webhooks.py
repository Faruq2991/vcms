"""
Webhooks router — admin-only management of webhook subscriptions.
Webhook secrets are write-only — never returned in GET responses.
"""
import secrets
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import require_admin
from app.database import get_db
from app.models.user import User
from app.models.webhook import Webhook
from app.schemas.webhook import WebhookCreate, WebhookOut, WebhookUpdate

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


@router.get("", response_model=List[WebhookOut])
def list_webhooks(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    return db.query(Webhook).order_by(Webhook.created_at.desc()).all()


@router.post("", response_model=WebhookOut, status_code=status.HTTP_201_CREATED)
def create_webhook(
    payload: WebhookCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    webhook = Webhook(
        name=payload.name,
        url=payload.url,
        secret=payload.secret,
        events=[e.value for e in payload.events],
    )
    db.add(webhook)
    db.commit()
    db.refresh(webhook)
    return webhook


@router.patch("/{webhook_id}", response_model=WebhookOut)
def update_webhook(
    webhook_id: int,
    payload: WebhookUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    webhook = db.get(Webhook, webhook_id)
    if not webhook:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")

    update_data = payload.model_dump(exclude_unset=True)
    if "events" in update_data:
        update_data["events"] = [e.value for e in update_data["events"]]

    for field, value in update_data.items():
        setattr(webhook, field, value)

    db.commit()
    db.refresh(webhook)
    return webhook


@router.delete("/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_webhook(
    webhook_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    webhook = db.get(Webhook, webhook_id)
    if not webhook:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")
    db.delete(webhook)
    db.commit()
