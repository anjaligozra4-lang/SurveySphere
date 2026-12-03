from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.teams import (
    TeamCreateRequest,
    TeamDetailResponse,
    TeamMemberSummary,
    TeamPerformanceResponse,
    TeamSummary,
    TeamUpdateRequest,
)
from app.services.audit_service import record_audit_log


async def _validate_supervisor(db: AsyncSession, supervisor_id: uuid.UUID) -> User:
    sup = await db.scalar(
        select(User).where(
            User.id == supervisor_id,
            User.deleted_at.is_(None),
            User.is_active.is_(True),
        )
    )
    if sup is None or sup.role is None or sup.role.name != ROLE_SUPERVISOR:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected user must be an active Supervisor",
        )
    return sup


async def _validate_worker(db: AsyncSession, user_id: uuid.UUID) -> User:
    worker = await db.scalar(
        select(User).where(
            User.id == user_id,
            User.deleted_at.is_(None),
            User.is_active.is_(True),
        )
    )
    if worker is None or worker.role is None or worker.role.name != ROLE_FIELD_WORKER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected user must be an active Field Worker",
        )
    return worker


async def _build_team_summary(db: AsyncSession, team: Team) -> TeamSummary:
    count = int(
        (
            await db.scalar(
                select(func.count(TeamMember.id)).where(
                    TeamMember.team_id == team.id,
                    TeamMember.is_active.is_(True),
                )
            )
        )
        or 0
    )
    return TeamSummary(
        id=team.id,
        name=team.name,
        description=team.description,
        supervisor_id=team.supervisor_id,
        supervisor_name=team.supervisor.full_name if team.supervisor else None,
        is_active=team.is_active,
        member_count=count,
        created_at=team.created_at,
        updated_at=team.updated_at,
    )


async def list_teams(db: AsyncSession, *, current_user: User) -> list[TeamSummary]:
    stmt = select(Team)
    if current_user.role and current_user.role.name == ROLE_SUPERVISOR:
        stmt = stmt.where(Team.supervisor_id == current_user.id)
    teams = list((await db.scalars(stmt.order_by(Team.name.asc()))).all())
    return [await _build_team_summary(db, t) for t in teams]


async def get_team_for_actor(db: AsyncSession, team_id: uuid.UUID, actor: User) -> Team:
    team = await db.scalar(select(Team).where(Team.id == team_id))
    if team is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")
    if actor.role and actor.role.name == ROLE_SUPERVISOR and team.supervisor_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access this team",
        )
    return team


async def get_team_detail(
    db: AsyncSession, *, team_id: uuid.UUID, actor: User
) -> TeamDetailResponse:
    team = await get_team_for_actor(db, team_id, actor)
    rows = list(
        (
            await db.scalars(
                select(TeamMember)
                .where(TeamMember.team_id == team.id, TeamMember.is_active.is_(True))
                .order_by(TeamMember.joined_at.asc())
            )
        ).all()
    )
    summary = await _build_team_summary(db, team)
    members = [
        TeamMemberSummary(
            user_id=m.user.id,
            full_name=m.user.full_name,
            email=m.user.email,
            phone=m.user.phone,
            is_active=m.user.is_active,
            joined_at=m.joined_at,
        )
        for m in rows
        if m.user and m.user.deleted_at is None
    ]
    return TeamDetailResponse(**summary.model_dump(), members=members)


async def create_team(
    db: AsyncSession,
    *,
    payload: TeamCreateRequest,
    actor: User,
    ip_address: str | None,
) -> TeamDetailResponse:
    existing = await db.scalar(select(Team).where(Team.name == payload.name.strip()))
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Team name already exists")

    if payload.supervisor_id:
        await _validate_supervisor(db, payload.supervisor_id)

    team = Team(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        supervisor_id=payload.supervisor_id,
        is_active=True,
    )
    db.add(team)
    await db.flush()

    for worker_id in set(payload.worker_ids):
        await _validate_worker(db, worker_id)
        db.add(TeamMember(team_id=team.id, user_id=worker_id, is_active=True))

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="teams.created",
        resource_type="team",
        resource_id=str(team.id),
        metadata={"name": team.name},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_team_detail(db, team_id=team.id, actor=actor)


async def update_team(
    db: AsyncSession,
    *,
    team_id: uuid.UUID,
    payload: TeamUpdateRequest,
    actor: User,
    ip_address: str | None,
) -> TeamDetailResponse:
    team = await get_team_for_actor(db, team_id, actor)
    changed_fields: dict[str, str | bool | None] = {}

    if "name" in payload.model_fields_set and payload.name is not None:
        cleaned_name = payload.name.strip()
        dup = await db.scalar(
            select(Team).where(Team.name == cleaned_name, Team.id != team.id)
        )
        if dup is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Team name already exists")
        team.name = cleaned_name
        changed_fields["name"] = cleaned_name

    if "description" in payload.model_fields_set:
        team.description = payload.description.strip() if payload.description else None
        changed_fields["description"] = team.description

    if "supervisor_id" in payload.model_fields_set:
        if payload.supervisor_id is None:
            team.supervisor_id = None
            team.supervisor = None
            changed_fields["supervisor_id"] = None
        else:
            sup = await _validate_supervisor(db, payload.supervisor_id)
            team.supervisor_id = sup.id
            team.supervisor = sup
            changed_fields["supervisor_id"] = str(sup.id)

    if "is_active" in payload.model_fields_set and payload.is_active is not None:
        team.is_active = payload.is_active
        changed_fields["is_active"] = payload.is_active

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="teams.updated",
        resource_type="team",
        resource_id=str(team.id),
        metadata=changed_fields or None,
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(team, ["supervisor"])
    return await get_team_detail(db, team_id=team.id, actor=actor)


async def add_worker_to_team(
    db: AsyncSession,
    *,
    team_id: uuid.UUID,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> TeamDetailResponse:
    team = await get_team_for_actor(db, team_id, actor)
    await _validate_worker(db, user_id)

    already = await db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == team.id,
            TeamMember.user_id == user_id,
            TeamMember.is_active.is_(True),
        )
    )
    if already is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Worker is already an active member of this team",
        )

    db.add(TeamMember(team_id=team.id, user_id=user_id, is_active=True))
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="teams.member_added",
        resource_type="team",
        resource_id=str(team.id),
        metadata={"worker_id": str(user_id)},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_team_detail(db, team_id=team.id, actor=actor)


async def remove_worker_from_team(
    db: AsyncSession,
    *,
    team_id: uuid.UUID,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> TeamDetailResponse:
    team = await get_team_for_actor(db, team_id, actor)
    membership = await db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == team.id,
            TeamMember.user_id == user_id,
            TeamMember.is_active.is_(True),
        )
    )
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active membership not found")

    membership.is_active = False
    membership.left_at = datetime.now(timezone.utc)
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="teams.member_removed",
        resource_type="team",
        resource_id=str(team.id),
        metadata={"worker_id": str(user_id)},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_team_detail(db, team_id=team.id, actor=actor)


async def transfer_worker(
    db: AsyncSession,
    *,
    source_team_id: uuid.UUID,
    target_team_id: uuid.UUID,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> TeamDetailResponse:
    if source_team_id == target_team_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Source and target teams must be different",
        )

    source_team = await get_team_for_actor(db, source_team_id, actor)
    target_team = await get_team_for_actor(db, target_team_id, actor)
    if actor.role and actor.role.name != ROLE_ADMIN:
        if source_team.supervisor_id != actor.id or target_team.supervisor_id != actor.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisors may only transfer workers between teams they supervise",
            )

    membership = await db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == source_team.id,
            TeamMember.user_id == user_id,
            TeamMember.is_active.is_(True),
        )
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Worker is not currently active in the source team",
        )

    membership.is_active = False
    membership.left_at = datetime.now(timezone.utc)

    already_in_target = await db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == target_team.id,
            TeamMember.user_id == user_id,
            TeamMember.is_active.is_(True),
        )
    )
    if already_in_target is None:
        db.add(TeamMember(team_id=target_team.id, user_id=user_id, is_active=True))

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="teams.worker_transferred",
        resource_type="team",
        resource_id=str(target_team.id),
        metadata={
            "worker_id": str(user_id),
            "source_team_id": str(source_team.id),
            "target_team_id": str(target_team.id),
        },
        ip_address=ip_address,
    )
    await db.commit()
    return await get_team_detail(db, team_id=target_team.id, actor=actor)


async def get_team_performance(
    db: AsyncSession, *, team_id: uuid.UUID, actor: User
) -> TeamPerformanceResponse:
    team = await get_team_for_actor(db, team_id, actor)
    active_members = int(
        (
            await db.scalar(
                select(func.count(TeamMember.id)).where(
                    TeamMember.team_id == team.id,
                    TeamMember.is_active.is_(True),
                )
            )
        )
        or 0
    )
    # Task & response counters integrate dynamically in Phase 5+ when those tables exist.
    return TeamPerformanceResponse(
        team_id=team.id,
        team_name=team.name,
        active_members=active_members,
        total_tasks=0,
        completed_tasks=0,
        overdue_tasks=0,
        submitted_responses=0,
        approved_responses=0,
    )
