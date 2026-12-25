"""
Webhook service — delivers event payloads to registered URLs.

Security:
- Each delivery is signed with HMAC-SHA256 using the webhook's secret.
- Recipients validate the X-VCMS-Signature header to confirm authenticity.
- Deliveries are fire-and-forget (async background task) with a 10s timeout.
"""
import hashlib
import hmac
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List

import httpx
from sqlalchemy.orm import Session

from app.models.webhook import Webhook, WebhookEvent

logger = logging.getLogger(__name__)


def _sign_payload(secret: str, payload: bytes) -> str:
    """HMAC-SHA256 signature — same pattern as GitHub webhooks."""
    sig = hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()
    return f"sha256={sig}"


async def dispatch_event(
    db: Session,
    event: WebhookEvent,
    data: Dict[str, Any],
) -> None:
    """
    Find all active webhooks subscribed to this event and deliver the payload.
    Runs as a background task — failures are logged, not raised.
    """
    webhooks: List[Webhook] = (
        db.query(Webhook)
        .filter(Webhook.is_active == True)
        .all()
    )

    # Filter to webhooks that subscribe to this event
    targets = [w for w in webhooks if event.value in (w.events or [])]
    if not targets:
        return

    payload_dict = {
        "event": event.value,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "data": data,
    }
    payload_bytes = json.dumps(payload_dict, default=str).encode()

    async with httpx.AsyncClient(timeout=10.0) as client:
        for webhook in targets:
            signature = _sign_payload(webhook.secret, payload_bytes)
            try:
                response = await client.post(
                    webhook.url,
                    content=payload_bytes,
                    headers={
                        "Content-Type": "application/json",
                        "X-VCMS-Event": event.value,
                        "X-VCMS-Signature": signature,
                    },
                )
                logger.info(
                    "Webhook %s delivered for event %s → %s",
                    webhook.id, event.value, response.status_code
                )
            except Exception as exc:
                logger.warning(
                    "Webhook %s delivery failed for event %s: %s",
                    webhook.id, event.value, exc
                )
