"""
Webhook delivery. Each organisation only ever receives its own events.

- Runs as a background task, so it opens its OWN database session
  (the request's session is already closed by then).
- Every delivery is signed: X-VCMS-Signature: sha256=HMAC(secret, body).
- Targets are re-checked against SSRF rules at delivery time, and redirects
  are not followed.
"""
import asyncio
import hashlib
import hmac
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict

import httpx

from app.database import SessionLocal
from app.models.webhook import Webhook, WebhookEvent
from app.services.net_safety import assert_public_https_url

logger = logging.getLogger(__name__)


def sign_payload(secret: str, payload: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


def shipment_ref(shipment) -> dict:
    """What every event says about the shipment it concerns."""
    return {
        "shipment_id": shipment.id, "title": shipment.title,
        "vins": [v.vin for v in shipment.vehicles], "containers": [c.number for c in shipment.containers],
    }


async def dispatch_event(organisation_id: int, event: WebhookEvent, data: Dict[str, Any]) -> None:
    db = SessionLocal()
    try:
        hooks = db.query(Webhook).filter(
            Webhook.organisation_id == organisation_id, Webhook.is_active.is_(True)
        ).all()
        targets = [(w.id, w.url, w.secret) for w in hooks if event.value in (w.events or [])]
    finally:
        db.close()
    if not targets:
        return

    body = json.dumps(
        {"event": event.value, "timestamp": datetime.now(timezone.utc).isoformat(), "data": data},
        default=str,
    ).encode()

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        for hook_id, url, secret in targets:
            try:
                await asyncio.to_thread(assert_public_https_url, url)
                resp = await client.post(url, content=body, headers={
                    "Content-Type": "application/json",
                    "X-VCMS-Event": event.value,
                    "X-VCMS-Signature": sign_payload(secret, body),
                })
                logger.info("Webhook %s -> %s (%s)", hook_id, event.value, resp.status_code)
            except Exception as exc:
                logger.warning("Webhook %s failed for %s: %s", hook_id, event.value, exc)
