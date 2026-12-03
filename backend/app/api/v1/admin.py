from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, require_admin
from app.models.audit import AuditLog, SystemSetting
from app.models.rbac import Role
from app.models.response import SurveyResponse
from app.models.survey import Survey
from app.models.task import Task
from app.models.team import Team
from app.models.tracking import TrackingSession
from app.models.user import User
from app.schemas.admin import (
    AdminOverviewResponse,
    AuditLogEntry,
    AuditLogListResponse,
    SystemSettingsPayload,
)
from app.services.audit_service import record_audit_log

router = APIRouter(prefix="/admin", tags=["Administration"])

SETTINGS_KEY = "organization_defaults"


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


async def _fetch_audit_entries(
    db: AsyncSession,
    *,
    action: str | None = None,
    resource_type: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[AuditLogEntry], int]:
    stmt = select(AuditLog)
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if resource_type:
        stmt = stmt.where(AuditLog.resource_type == resource_type.strip())

    total = int((await db.scalar(select(func.count()).select_from(stmt.subquery()))) or 0)
    rows = list(
        (await db.scalars(stmt.order_by(AuditLog.created_at.desc()).limit(limit).offset(offset))).all()
    )
    actor_ids = {row.actor_id for row in rows if row.actor_id is not None}
    email_map: dict = {}
    if actor_ids:
        users = list((await db.scalars(select(User).where(User.id.in_(actor_ids)))).all())
        email_map = {u.id: u.email for u in users}

    entries = [
        AuditLogEntry(
            id=row.id,
            actor_id=row.actor_id,
            actor_email=email_map.get(row.actor_id),
            action=row.action,
            resource_type=row.resource_type,
            resource_id=row.resource_id,
            metadata_json=row.metadata_json,
            ip_address=row.ip_address,
            created_at=row.created_at,
        )
        for row in rows
    ]
    return entries, total


@router.get("/overview", response_model=AdminOverviewResponse)
async def get_admin_overview(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminOverviewResponse:
    total_users = int(
        (await db.scalar(select(func.count(User.id)).where(User.deleted_at.is_(None)))) or 0
    )
    active_users = int(
        (
            await db.scalar(
                select(func.count(User.id)).where(
                    User.deleted_at.is_(None), User.is_active.is_(True)
                )
            )
        )
        or 0
    )
    role_counts: dict[str, int] = {}
    for role_name in (ROLE_ADMIN, ROLE_SUPERVISOR, ROLE_FIELD_WORKER):
        role_row = await db.scalar(select(Role).where(Role.name == role_name))
        if role_row:
            role_counts[role_name] = int(
                (
                    await db.scalar(
                        select(func.count(User.id)).where(
                            User.role_id == role_row.id, User.deleted_at.is_(None)
                        )
                    )
                )
                or 0
            )
        else:
            role_counts[role_name] = 0

    active_teams_count = int(
        (await db.scalar(select(func.count(Team.id)).where(Team.is_active.is_(True)))) or 0
    )
    total_surveys = int(
        (await db.scalar(select(func.count(Survey.id)).where(Survey.deleted_at.is_(None)))) or 0
    )
    active_surveys = int(
        (
            await db.scalar(
                select(func.count(Survey.id)).where(
                    Survey.deleted_at.is_(None), Survey.status == "published"
                )
            )
        )
        or 0
    )
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    total_tasks = int((await db.scalar(select(func.count(Task.id)))) or 0)
    pending_tasks = int(
        (
            await db.scalar(
                select(func.count(Task.id)).where(
                    Task.status.in_(["pending", "assigned", "accepted", "in_progress"])
                )
            )
        )
        or 0
    )
    completed_tasks = int(
        (await db.scalar(select(func.count(Task.id)).where(Task.status == "completed"))) or 0
    )
    live_workers_count = int(
        (
            await db.scalar(
                select(func.count(func.distinct(TrackingSession.worker_id))).where(
                    TrackingSession.status == "active"
                )
            )
        )
        or 0
    )
    overdue_tasks = int(
        (
            await db.scalar(
                select(func.count(Task.id)).where(
                    Task.deadline < now,
                    Task.status.notin_(["completed", "cancelled", "submitted"]),
                )
            )
        )
        or 0
    )
    total_responses = int((await db.scalar(select(func.count(SurveyResponse.id)))) or 0)
    flagged_responses = int(
        (
            await db.scalar(
                select(func.count(SurveyResponse.id)).where(
                    SurveyResponse.risk_level.in_(["medium", "high"])
                )
            )
        )
        or 0
    )
    recent_audit, _ = await _fetch_audit_entries(db, limit=10, offset=0)

    return AdminOverviewResponse(
        total_users=total_users,
        active_users=active_users,
        admins_count=role_counts[ROLE_ADMIN],
        supervisors_count=role_counts[ROLE_SUPERVISOR],
        field_workers_count=role_counts[ROLE_FIELD_WORKER],
        active_teams_count=active_teams_count,
        live_workers_count=live_workers_count,
        total_surveys=total_surveys,
        active_surveys=active_surveys,
        total_tasks=total_tasks,
        pending_tasks=pending_tasks,
        completed_tasks=completed_tasks,
        overdue_tasks=overdue_tasks,
        total_responses=total_responses,
        flagged_responses=flagged_responses,
        recent_audit_events=recent_audit,
    )


@router.get("/audit-logs", response_model=AuditLogListResponse)
async def list_audit_logs(
    action: str | None = Query(default=None),
    resource_type: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AuditLogListResponse:
    items, total = await _fetch_audit_entries(
        db, action=action, resource_type=resource_type, limit=limit, offset=offset
    )
    return AuditLogListResponse(items=items, total=total)


@router.get("/settings", response_model=SystemSettingsPayload)
async def get_system_settings(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SystemSettingsPayload:
    row = await db.scalar(select(SystemSetting).where(SystemSetting.key == SETTINGS_KEY))
    if row is None:
        return SystemSettingsPayload()
    return SystemSettingsPayload(**row.value_json)


@router.patch("/settings", response_model=SystemSettingsPayload)
async def update_system_settings(
    payload: SystemSettingsPayload,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SystemSettingsPayload:
    row = await db.scalar(select(SystemSetting).where(SystemSetting.key == SETTINGS_KEY))
    data = payload.model_dump()
    if row is None:
        row = SystemSetting(key=SETTINGS_KEY, value_json=data, updated_by=actor.id)
        db.add(row)
    else:
        row.value_json = data
        row.updated_by = actor.id

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="settings.updated",
        resource_type="system_setting",
        resource_id=SETTINGS_KEY,
        metadata=data,
        ip_address=_client_ip(request),
    )
    await db.commit()
    return payload
