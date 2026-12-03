import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import ROLE_ADMIN, require_admin, require_supervisor_or_admin
from app.models.user import User
from app.schemas.teams import (
    TeamCreateRequest,
    TeamDetailResponse,
    TeamMemberAddRequest,
    TeamPerformanceResponse,
    TeamSummary,
    TeamTransferRequest,
    TeamUpdateRequest,
)
from app.services import team_service

router = APIRouter(prefix="/teams", tags=["Teams"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("", response_model=list[TeamSummary])
async def list_teams(
    current_user: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[TeamSummary]:
    return await team_service.list_teams(db, current_user=current_user)


@router.post("", response_model=TeamDetailResponse, status_code=201)
async def create_team(
    payload: TeamCreateRequest,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    return await team_service.create_team(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.get("/{team_id}", response_model=TeamDetailResponse)
async def get_team(
    team_id: uuid.UUID,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    return await team_service.get_team_detail(db, team_id=team_id, actor=actor)


@router.patch("/{team_id}", response_model=TeamDetailResponse)
async def update_team(
    team_id: uuid.UUID,
    payload: TeamUpdateRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    if actor.role and actor.role.name != ROLE_ADMIN:
        if "supervisor_id" in payload.model_fields_set or "is_active" in payload.model_fields_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Administrators may reassign team supervisors or deactivate teams",
            )
    return await team_service.update_team(
        db, team_id=team_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{team_id}/members", response_model=TeamDetailResponse)
async def add_team_member(
    team_id: uuid.UUID,
    payload: TeamMemberAddRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    return await team_service.add_worker_to_team(
        db,
        team_id=team_id,
        user_id=payload.user_id,
        actor=actor,
        ip_address=_client_ip(request),
    )


@router.delete("/{team_id}/members/{user_id}", response_model=TeamDetailResponse)
async def remove_team_member(
    team_id: uuid.UUID,
    user_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    return await team_service.remove_worker_from_team(
        db, team_id=team_id, user_id=user_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{team_id}/transfer", response_model=TeamDetailResponse)
async def transfer_team_member(
    team_id: uuid.UUID,
    payload: TeamTransferRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamDetailResponse:
    return await team_service.transfer_worker(
        db,
        source_team_id=team_id,
        target_team_id=payload.target_team_id,
        user_id=payload.user_id,
        actor=actor,
        ip_address=_client_ip(request),
    )


@router.get("/{team_id}/performance", response_model=TeamPerformanceResponse)
async def get_team_performance(
    team_id: uuid.UUID,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TeamPerformanceResponse:
    return await team_service.get_team_performance(db, team_id=team_id, actor=actor)
