import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import require_admin
from app.models.user import User
from app.schemas.auth import MessageResponse, UserSummary
from app.schemas.users import (
    UserActivityResponse,
    UserCreateRequest,
    UserListResponse,
    UserResetAccessRequest,
    UserUpdateRequest,
    WorkerInvitationOut,
    WorkerInviteRequest,
)
from app.services import user_service

router = APIRouter(prefix="/users", tags=["Users"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("", response_model=UserListResponse)
async def list_users(
    search: str | None = Query(default=None),
    role: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserListResponse:
    return await user_service.list_users(
        db, search=search, role=role, is_active=is_active, limit=limit, offset=offset
    )


@router.post("", response_model=UserSummary, status_code=201)
async def create_user(
    payload: UserCreateRequest,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    return await user_service.create_user(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.get("/workers/invitations", response_model=list[WorkerInvitationOut])
async def list_worker_invitations(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[WorkerInvitationOut]:
    return await user_service.list_worker_invitations(db)


@router.post("/workers/invite", response_model=WorkerInvitationOut, status_code=201)
async def invite_worker(
    payload: WorkerInviteRequest,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> WorkerInvitationOut:
    return await user_service.invite_field_worker(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/workers/{user_id}/resend-invitation", response_model=WorkerInvitationOut)
async def resend_worker_invitation(
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> WorkerInvitationOut:
    return await user_service.resend_worker_invitation(
        db, user_id=user_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/workers/{user_id}/cancel-invitation", response_model=WorkerInvitationOut)
async def cancel_worker_invitation(
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> WorkerInvitationOut:
    return await user_service.cancel_worker_invitation(
        db, user_id=user_id, actor=actor, ip_address=_client_ip(request)
    )


@router.get("/{user_id}", response_model=UserSummary)
async def get_user(
    user_id: uuid.UUID,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    user = await user_service.get_user_by_id(db, user_id)
    return user_service.to_user_summary(user)


@router.patch("/{user_id}", response_model=UserSummary)
async def update_user(
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    return await user_service.update_user(
        db, user_id=user_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{user_id}/activate", response_model=UserSummary)
async def activate_user(
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    return await user_service.set_user_active_status(
        db, user_id=user_id, active=True, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{user_id}/deactivate", response_model=UserSummary)
async def deactivate_user(
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    return await user_service.set_user_active_status(
        db, user_id=user_id, active=False, actor=actor, ip_address=_client_ip(request)
    )


@router.delete("/{user_id}", response_model=MessageResponse)
async def delete_user(
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await user_service.soft_delete_user(
        db, user_id=user_id, actor=actor, ip_address=_client_ip(request)
    )
    return MessageResponse(message="User deleted safely while preserving historical records")


@router.post("/{user_id}/reset-access", response_model=MessageResponse)
async def reset_user_access(
    user_id: uuid.UUID,
    payload: UserResetAccessRequest,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    msg = await user_service.reset_user_access(
        db, user_id=user_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )
    return MessageResponse(message=msg)


@router.get("/{user_id}/activity", response_model=UserActivityResponse)
async def get_user_activity(
    user_id: uuid.UUID,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserActivityResponse:
    return await user_service.get_user_activity(db, user_id)
