from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification, NotificationPreference


async def create_notification(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    notif_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
) -> Notification | None:
    pref = await db.scalar(
        select(NotificationPreference).where(NotificationPreference.user_id == user_id)
    )
    if pref:
        if not pref.in_app_enabled:
            return None
        if notif_type in (pref.muted_types_json or []):
            return None

    notif = Notification(
        user_id=user_id,
        type=notif_type,
        title=title[:200],
        body=body,
        link_url=link_url,
        is_read=False,
    )
    db.add(notif)
    await db.flush()
    return notif


async def list_user_notifications(
    db: AsyncSession, *, user_id: uuid.UUID, unread_only: bool = False
) -> tuple[list[Notification], int]:
    stmt = select(Notification).where(Notification.user_id == user_id)
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    rows = list((await db.scalars(stmt.order_by(Notification.created_at.desc()).limit(100))).all())
    unread = int(
        (
            await db.scalar(
                select(func.count(Notification.id)).where(
                    Notification.user_id == user_id, Notification.is_read.is_(False)
                )
            )
        )
        or 0
    )
    return rows, unread


async def mark_notification_read(
    db: AsyncSession, *, notification_id: uuid.UUID, user_id: uuid.UUID
) -> Notification:
    notif = await db.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.user_id == user_id
        )
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    notif.is_read = True
    notif.read_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(notif)
    return notif


async def mark_all_read(db: AsyncSession, *, user_id: uuid.UUID) -> None:
    await db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        .values(is_read=True, read_at=datetime.now(timezone.utc))
    )
    await db.commit()


async def get_preferences(db: AsyncSession, *, user_id: uuid.UUID) -> NotificationPreference:
    pref = await db.scalar(
        select(NotificationPreference).where(NotificationPreference.user_id == user_id)
    )
    if pref is None:
        pref = NotificationPreference(
            user_id=user_id, in_app_enabled=True, email_enabled=False, muted_types_json=[]
        )
        db.add(pref)
        await db.commit()
        await db.refresh(pref)
    return pref


async def update_preferences(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    in_app_enabled: bool,
    email_enabled: bool,
    muted_types: list[str],
) -> NotificationPreference:
    pref = await get_preferences(db, user_id=user_id)
    pref.in_app_enabled = in_app_enabled
    pref.email_enabled = email_enabled
    pref.muted_types_json = muted_types
    await db.commit()
    await db.refresh(pref)
    return pref
