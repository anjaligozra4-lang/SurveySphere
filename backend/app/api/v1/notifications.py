from datetime import datetime
import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import get_current_user
from app.models.user import User
from app.schemas.auth import MessageResponse
from app.services import notification_service

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class NotificationOut(BaseModel):
    id: uuid.UUID
    type: str
    title: str
    body: str
    link_url: str | None
    is_read: bool
    read_at: datetime | None
    created_at: datetime


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    unread_count: int


class NotificationPreferencesPayload(BaseModel):
    in_app_enabled: bool = True
    email_enabled: bool = False
    muted_types: list[str] = []


@router.get("", response_model=NotificationListOut)
async def list_notifications(
    unread_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationListOut:
    rows, unread = await notification_service.list_user_notifications(
        db, user_id=current_user.id, unread_only=unread_only
    )
    return NotificationListOut(
        items=[
            NotificationOut(
                id=r.id,
                type=r.type,
                title=r.title,
                body=r.body,
                link_url=r.link_url,
                is_read=r.is_read,
                read_at=r.read_at,
                created_at=r.created_at,
            )
            for r in rows
        ],
        unread_count=unread,
    )


@router.patch("/{notification_id}/read", response_model=NotificationOut)
async def mark_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationOut:
    r = await notification_service.mark_notification_read(
        db, notification_id=notification_id, user_id=current_user.id
    )
    return NotificationOut(
        id=r.id,
        type=r.type,
        title=r.title,
        body=r.body,
        link_url=r.link_url,
        is_read=r.is_read,
        read_at=r.read_at,
        created_at=r.created_at,
    )


@router.post("/read-all", response_model=MessageResponse)
async def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await notification_service.mark_all_read(db, user_id=current_user.id)
    return MessageResponse(message="All notifications marked as read")


@router.get("/preferences", response_model=NotificationPreferencesPayload)
async def get_preferences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferencesPayload:
    pref = await notification_service.get_preferences(db, user_id=current_user.id)
    return NotificationPreferencesPayload(
        in_app_enabled=pref.in_app_enabled,
        email_enabled=pref.email_enabled,
        muted_types=list(pref.muted_types_json or []),
    )


@router.patch("/preferences", response_model=NotificationPreferencesPayload)
async def update_preferences(
    payload: NotificationPreferencesPayload,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferencesPayload:
    pref = await notification_service.update_preferences(
        db,
        user_id=current_user.id,
        in_app_enabled=payload.in_app_enabled,
        email_enabled=payload.email_enabled,
        muted_types=payload.muted_types,
    )
    return NotificationPreferencesPayload(
        in_app_enabled=pref.in_app_enabled,
        email_enabled=pref.email_enabled,
        muted_types=list(pref.muted_types_json or []),
    )
