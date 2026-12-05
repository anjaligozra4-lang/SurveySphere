import asyncio
from datetime import datetime, timedelta, timezone
import logging
import uuid

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.models.email_outbox import EmailOutbox
from app.services.email_service import send_notification_email

logger = logging.getLogger(__name__)
MAX_ATTEMPTS = 5
CLAIM_TIMEOUT = timedelta(minutes=10)


async def enqueue_email(
    db: AsyncSession,
    *,
    event_key: str,
    event_type: str,
    recipient_email: str,
    subject: str,
    body: str,
    recipient_user_id: uuid.UUID | None = None,
    task_id: uuid.UUID | None = None,
    available_at: datetime | None = None,
) -> None:
    await db.execute(
        insert(EmailOutbox)
        .values(
            event_key=event_key,
            event_type=event_type,
            recipient_user_id=recipient_user_id,
            task_id=task_id,
            recipient_email=recipient_email,
            subject=subject[:255],
            body=body,
            status="pending",
            attempts=0,
            available_at=available_at or datetime.now(timezone.utc),
        )
        .on_conflict_do_nothing(constraint="uq_email_outbox_event_key")
    )


async def dispatch_due_emails_once(batch_size: int = 20) -> int:
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        rows = list(
            (
                await db.scalars(
                    select(EmailOutbox)
                    .where(
                        or_(
                            (EmailOutbox.status == "pending")
                            & (EmailOutbox.available_at <= now),
                            (EmailOutbox.status == "sending")
                            & (EmailOutbox.claimed_at <= now - CLAIM_TIMEOUT),
                        )
                    )
                    .order_by(EmailOutbox.available_at, EmailOutbox.created_at)
                    .limit(batch_size)
                    .with_for_update(skip_locked=True)
                )
            ).all()
        )
        if not rows:
            return 0

        for row in rows:
            row.status = "sending"
            row.claimed_at = now
            row.attempts += 1
        await db.commit()
        messages = [
            (row.id, row.recipient_email, row.subject, row.body, row.attempts)
            for row in rows
        ]

    for row_id, recipient_email, subject, body, attempts in messages:
        sent, error = await send_notification_email(
            recipient_email=recipient_email, subject=subject, body=body
        )
        async with AsyncSessionLocal() as db:
            row = await db.scalar(select(EmailOutbox).where(EmailOutbox.id == row_id))
            if row is None:
                logger.error("Email outbox row disappeared after delivery attempt: %s", row_id)
                continue
            row.claimed_at = None
            row.last_error = error
            if sent:
                row.status = "sent"
                row.sent_at = datetime.now(timezone.utc)
            elif error == "SMTP delivery is not enabled" or attempts >= MAX_ATTEMPTS:
                row.status = "failed"
            else:
                row.status = "pending"
                row.available_at = datetime.now(timezone.utc) + timedelta(
                    seconds=min(60 * 2 ** attempts, 3600)
                )
            await db.commit()
    return len(messages)


async def run_email_outbox_worker() -> None:
    while True:
        try:
            processed = await dispatch_due_emails_once()
            if processed == 0:
                await asyncio.sleep(5)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Email outbox dispatch cycle failed")
            await asyncio.sleep(5)
