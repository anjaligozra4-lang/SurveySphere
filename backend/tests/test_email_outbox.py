from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.services import email_outbox_service


@pytest.mark.asyncio
async def test_email_outbox_retries_then_marks_successful_delivery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(timezone.utc)
    row = SimpleNamespace(
        id="outbox-entry",
        recipient_email="worker@example.com",
        subject="New task",
        body="Task details",
        status="pending",
        attempts=0,
        available_at=now - timedelta(seconds=1),
        claimed_at=None,
        sent_at=None,
        last_error=None,
        created_at=now,
    )
    results: list[tuple[bool, str | None]] = [
        (False, "SMTP unavailable"),
        (True, None),
    ]

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def scalars(self, _stmt):
            rows = [row] if row.status == "pending" else []
            return SimpleNamespace(all=lambda: rows)

        async def scalar(self, _stmt):
            return row

        async def commit(self):
            return None

    monkeypatch.setattr(email_outbox_service, "AsyncSessionLocal", FakeSession)

    async def fake_send(**_kwargs):
        return results.pop(0)

    monkeypatch.setattr(email_outbox_service, "send_notification_email", fake_send)

    assert await email_outbox_service.dispatch_due_emails_once() == 1
    assert row.status == "pending"
    assert row.attempts == 1
    assert row.last_error == "SMTP unavailable"
    assert row.available_at > now

    row.available_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    assert await email_outbox_service.dispatch_due_emails_once() == 1
    assert row.status == "sent"
    assert row.attempts == 2
    assert row.last_error is None
    assert row.sent_at is not None
