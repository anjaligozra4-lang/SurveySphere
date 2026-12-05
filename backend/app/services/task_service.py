from datetime import datetime, timezone
import math
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.audit import AuditLog, SystemSetting
from app.models.survey import Survey, SurveyAssignment, SurveyLocation, SurveyVersion
from app.models.task import Task, TaskHistory
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.tasks import (
    TaskAssignRequest,
    TaskAssignmentPermissionsResponse,
    TaskCreateRequest,
    TaskDetailResponse,
    TaskHistoryItem,
    TaskSummary,
    TaskUpdateRequest,
    WorkerRecommendation,
)
from app.services.audit_service import record_audit_log
from app.services.email_service import send_task_assignment_email
from app.services.notification_service import create_notification

settings = get_settings()

ALLOWED_TASK_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"assigned", "cancelled"},
    "assigned": {"accepted", "in_progress", "assigned", "cancelled"},
    "accepted": {"in_progress", "assigned", "cancelled"},
    "in_progress": {"submitted", "assigned", "cancelled"},
    "submitted": {"under_review", "completed", "rejected"},
    "under_review": {"completed", "rejected", "in_progress"},
    "rejected": {"in_progress", "assigned", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}

WORKER_ALLOWED_TARGETS = {"accepted", "in_progress", "submitted"}


def validate_task_transition(current_status: str, new_status: str, role_name: str) -> None:
    allowed = ALLOWED_TASK_TRANSITIONS.get(current_status, set())
    if new_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid task status transition: '{current_status}' -> '{new_status}'",
        )
    if role_name == ROLE_FIELD_WORKER and new_status not in WORKER_ALLOWED_TARGETS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Field workers cannot transition tasks to administrative review statuses",
        )


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _resolve_task_parent_campaign(task: Task) -> tuple[uuid.UUID | None, str | None]:
    parent_campaign = getattr(task, "parent_campaign", None)
    parent_campaign_id = getattr(task, "parent_campaign_id", None)
    survey = getattr(task, "survey", None)
    if parent_campaign is not None:
        return getattr(parent_campaign, "id", parent_campaign_id), parent_campaign.title
    if parent_campaign_id is not None and survey is not None and getattr(survey, "id", task.survey_id) == parent_campaign_id:
        return getattr(survey, "id", task.survey_id), survey.title
    if survey is not None:
        parent_survey = getattr(survey, "parent_survey", None)
        if parent_survey is not None:
            return getattr(parent_survey, "id", getattr(survey, "parent_survey_id", None)), parent_survey.title
        return getattr(survey, "id", task.survey_id), survey.title
    return parent_campaign_id, None


def _serialize_task(
    task: Task,
    *,
    notification_status: str = "pending",
    notification_error: str | None = None,
) -> TaskSummary:
    now = datetime.now(timezone.utc)
    is_overdue = bool(
        task.deadline
        and task.deadline < now
        and task.status not in {"completed", "cancelled", "submitted"}
    )
    parent_campaign_id, parent_campaign_title = _resolve_task_parent_campaign(task)
    assigned_to = getattr(task, "assigned_to", None)
    location = getattr(task, "location", None)
    return TaskSummary(
        id=task.id,
        survey_id=task.survey_id,
        survey_title=task.survey.title if task.survey else "",
        parent_campaign_id=parent_campaign_id,
        parent_campaign_title=parent_campaign_title,
        survey_version_id=task.survey_version_id,
        team_id=task.team_id,
        team_name=task.team.name if task.team else None,
        assigned_to_id=task.assigned_to_id,
        assigned_to_name=assigned_to.full_name if assigned_to else None,
        assigned_to_email=getattr(assigned_to, "email", None) if assigned_to else None,
        location_id=task.location_id,
        location_name=location.name if location else None,
        location_district=getattr(location, "district", None) if location else None,
        location_constituency=getattr(location, "constituency", None) if location else None,
        location_latitude=location.latitude if location else None,
        location_longitude=location.longitude if location else None,
        location_radius_meters=location.radius_meters if location else None,
        title=task.title,
        instructions=task.instructions,
        priority=task.priority,
        status=task.status,
        deadline=task.deadline,
        is_overdue=is_overdue,
        notification_status=notification_status,  # type: ignore[arg-type]
        notification_error=notification_error,
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


async def _load_task_notification_statuses(
    db: AsyncSession, task_ids: list[uuid.UUID]
) -> dict[str, tuple[str, str | None]]:
    if not task_ids or not hasattr(db, "scalars"):
        return {}
    str_ids = [str(tid) for tid in task_ids]
    rows = list(
        (
            await db.scalars(
                select(AuditLog)
                .where(
                    AuditLog.resource_type == "task",
                    AuditLog.resource_id.in_(str_ids),
                    AuditLog.action.in_(
                        ["tasks.assignment_email_sent", "tasks.assignment_email_failed"]
                    ),
                )
                .order_by(AuditLog.created_at.desc())
            )
        ).all()
    )
    out: dict[str, tuple[str, str | None]] = {}
    for log in rows:
        if not log.resource_id or log.resource_id in out:
            continue
        if log.action == "tasks.assignment_email_sent":
            out[log.resource_id] = ("sent", None)
        else:
            meta = log.metadata_json if isinstance(log.metadata_json, dict) else {}
            out[log.resource_id] = ("failed", meta.get("error"))
    return out


async def _send_task_assignment_notification_email(
    db: AsyncSession,
    *,
    task: Task,
    actor: User,
    worker: User,
    ip_address: str | None,
) -> tuple[bool, str | None]:
    _, main_campaign_title = _resolve_task_parent_campaign(task)
    survey_title = task.survey.title if getattr(task, "survey", None) else "Survey"
    team = getattr(task, "team", None)
    if team is None and task.team_id is not None:
        team = await db.scalar(select(Team).where(Team.id == task.team_id))
    location = getattr(task, "location", None)
    if location is None and task.location_id is not None:
        location = await db.scalar(
            select(SurveyLocation).where(SurveyLocation.id == task.location_id)
        )
    sup_name = team.supervisor.full_name if team and getattr(team, "supervisor", None) else None
    deadline_str = task.deadline.strftime("%Y-%m-%d %H:%M UTC") if task.deadline else None
    login_link = f"{settings.FRONTEND_URL.rstrip('/')}/login"

    sent, err_summary = await send_task_assignment_email(
        recipient_email=worker.email,
        worker_name=worker.full_name,
        assigned_by_name=getattr(actor, "full_name", None) or actor.email,
        task_title=task.title,
        main_campaign_title=main_campaign_title or survey_title,
        survey_title=survey_title,
        priority=task.priority,
        deadline_str=deadline_str,
        team_name=team.name if team else None,
        district=getattr(location, "district", None) if location else None,
        constituency=getattr(location, "constituency", None) if location else None,
        area_name=getattr(location, "name", None) if location else None,
        supervisor_name=sup_name,
        instructions=task.instructions,
        login_link=login_link,
    )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.assignment_email_sent" if sent else "tasks.assignment_email_failed",
        resource_type="task",
        resource_id=str(task.id),
        metadata={
            "recipient_user_id": str(worker.id),
            "status": "sent" if sent else "failed",
            "error": err_summary,
        },
        ip_address=ip_address,
    )
    return sent, err_summary


async def is_supervisor_task_assignment_allowed(db: AsyncSession) -> bool:
    """Return True only when an administrator explicitly allows supervisors to assign tasks."""
    setting = await db.scalar(
        select(SystemSetting).where(SystemSetting.key == "organization_defaults")
    )
    if setting is None or not isinstance(setting.value_json, dict):
        return False
    return bool(setting.value_json.get("allow_supervisor_task_assignment", False))


async def get_task_permissions(
    db: AsyncSession, *, actor: User
) -> TaskAssignmentPermissionsResponse:
    role = actor.role.name if actor.role else ""
    if role == ROLE_ADMIN:
        return TaskAssignmentPermissionsResponse(can_assign_tasks=True)
    if role == ROLE_SUPERVISOR:
        return TaskAssignmentPermissionsResponse(
            can_assign_tasks=await is_supervisor_task_assignment_allowed(db)
        )
    return TaskAssignmentPermissionsResponse(can_assign_tasks=False)


async def _validate_active_worker(db: AsyncSession, worker_id: uuid.UUID) -> User:
    worker = await db.scalar(
        select(User).where(
            User.id == worker_id,
            User.deleted_at.is_(None),
            User.is_active.is_(True),
        )
    )
    if worker is None or worker.role is None or worker.role.name != ROLE_FIELD_WORKER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assignee must be an active Field Worker",
        )
    return worker


async def _load_task(db: AsyncSession, task_id: uuid.UUID) -> Task:
    task = await db.scalar(
        select(Task)
        .where(Task.id == task_id)
        .options(selectinload(Task.history))
        .execution_options(populate_existing=True)
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


async def _authorize_task_scope(db: AsyncSession, task: Task, actor: User) -> None:
    role = actor.role.name if actor.role else ""
    if role == ROLE_ADMIN:
        return
    if role == ROLE_FIELD_WORKER:
        if task.assigned_to_id != actor.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not assigned to you")
        return
    if role == ROLE_SUPERVISOR:
        team_ids = set(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        survey_ids = set(
            (
                await db.scalars(
                    select(SurveyAssignment.survey_id).where(
                        SurveyAssignment.supervisor_id == actor.id
                    )
                )
            ).all()
        )
        if task.team_id in team_ids or task.survey_id in survey_ids or task.assigned_by_id == actor.id:
            return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Task access denied")


async def list_tasks(
    db: AsyncSession,
    *,
    actor: User,
    status_filter: str | None = None,
    survey_id: uuid.UUID | None = None,
) -> list[TaskSummary]:
    stmt = select(Task).order_by(Task.created_at.desc())
    if status_filter:
        stmt = stmt.where(Task.status == status_filter)
    if survey_id:
        stmt = stmt.where(Task.survey_id == survey_id)

    role = actor.role.name if actor.role else ""
    if role == ROLE_FIELD_WORKER:
        stmt = stmt.where(Task.assigned_to_id == actor.id)
    elif role == ROLE_SUPERVISOR:
        team_ids = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        survey_ids = list(
            (
                await db.scalars(
                    select(SurveyAssignment.survey_id).where(
                        SurveyAssignment.supervisor_id == actor.id
                    )
                )
            ).all()
        )
        from sqlalchemy import or_

        filters = [Task.assigned_by_id == actor.id]
        if team_ids:
            filters.append(Task.team_id.in_(team_ids))
        if survey_ids:
            filters.append(Task.survey_id.in_(survey_ids))
        stmt = stmt.where(or_(*filters))

    rows = list((await db.scalars(stmt)).all())
    notif_map = await _load_task_notification_statuses(db, [t.id for t in rows])
    return [
        _serialize_task(
            t,
            notification_status=notif_map.get(str(t.id), ("pending", None))[0],
            notification_error=notif_map.get(str(t.id), ("pending", None))[1],
        )
        for t in rows
    ]


async def get_task_detail(
    db: AsyncSession, *, task_id: uuid.UUID, actor: User
) -> TaskDetailResponse:
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    notif_map = await _load_task_notification_statuses(db, [task.id])
    notif_status, notif_error = notif_map.get(str(task.id), ("pending", None))
    summary = _serialize_task(
        task, notification_status=notif_status, notification_error=notif_error
    )
    return TaskDetailResponse(
        **summary.model_dump(),
        history=[
            TaskHistoryItem(
                id=h.id,
                changed_by_id=h.changed_by_id,
                from_status=h.from_status,
                to_status=h.to_status,
                note=h.note,
                created_at=h.created_at,
            )
            for h in task.history
        ],
    )


async def _resolve_and_validate_parent_campaign(
    db: AsyncSession, *, survey: Survey, requested_parent_id: uuid.UUID | None
) -> Survey:
    """Validate that the selected survey belongs to the selected original main campaign."""
    if requested_parent_id is None:
        if survey.parent_survey_id is not None:
            parent = await db.scalar(
                select(Survey).where(
                    Survey.id == survey.parent_survey_id, Survey.deleted_at.is_(None)
                )
            )
            if parent is not None:
                return parent
        return survey

    parent = await db.scalar(
        select(Survey).where(Survey.id == requested_parent_id, Survey.deleted_at.is_(None))
    )
    if parent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original main survey/campaign not found",
        )
    belongs = survey.parent_survey_id == parent.id or (
        survey.parent_survey_id is None and survey.id == parent.id
    )
    if not belongs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected survey/questionnaire does not belong to the selected original main survey/campaign",
        )
    return parent


async def create_task(
    db: AsyncSession, *, payload: TaskCreateRequest, actor: User, ip_address: str | None
) -> TaskDetailResponse:
    survey = await db.scalar(
        select(Survey).where(Survey.id == payload.survey_id, Survey.deleted_at.is_(None))
    )
    if survey is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey not found")

    parent_campaign = await _resolve_and_validate_parent_campaign(
        db, survey=survey, requested_parent_id=payload.parent_campaign_id
    )

    published_version = await db.scalar(
        select(SurveyVersion)
        .where(SurveyVersion.survey_id == survey.id, SurveyVersion.is_published.is_(True))
        .order_by(SurveyVersion.version_number.desc())
    )
    if published_version is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Survey must have a published version before creating field tasks",
        )

    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        assigned = await db.scalar(
            select(SurveyAssignment).where(
                SurveyAssignment.survey_id == survey.id,
                SurveyAssignment.supervisor_id == actor.id,
            )
        )
        if assigned is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only create tasks for surveys assigned to you",
            )
        if payload.assigned_to_id is not None and not await is_supervisor_task_assignment_allowed(db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisors are not permitted to assign tasks unless enabled by an administrator",
            )

    assigned_worker: User | None = None
    if payload.assigned_to_id is not None:
        assigned_worker = await _validate_active_worker(db, payload.assigned_to_id)

    if payload.location_id is not None:
        loc_exists = await db.scalar(
            select(SurveyLocation.id).where(SurveyLocation.id == payload.location_id)
        )
        if loc_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected survey area/location was not found",
            )

    initial_status = "assigned" if payload.assigned_to_id else "pending"
    task = Task(
        survey_id=survey.id,
        parent_campaign_id=parent_campaign.id,
        survey_version_id=published_version.id,
        team_id=payload.team_id,
        assigned_to_id=payload.assigned_to_id,
        assigned_by_id=actor.id,
        location_id=payload.location_id,
        title=payload.title.strip(),
        instructions=payload.instructions,
        priority=payload.priority,
        status=initial_status,
        deadline=payload.deadline,
    )
    db.add(task)
    await db.flush()

    db.add(
        TaskHistory(
            task_id=task.id,
            changed_by_id=actor.id,
            from_status=None,
            to_status=initial_status,
            note="Task created",
        )
    )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.created",
        resource_type="task",
        resource_id=str(task.id),
        ip_address=ip_address,
    )
    if task.assigned_to_id:
        await create_notification(
            db,
            user_id=task.assigned_to_id,
            notif_type="task_assigned",
            title="New Task Assigned",
            body=f"You have been assigned: {task.title}",
            link_url="/worker/tasks",
        )
    await db.commit()
    if assigned_worker is not None:
        await _send_task_assignment_notification_email(
            db, task=task, actor=actor, worker=assigned_worker, ip_address=ip_address
        )
        await db.commit()
    return await get_task_detail(db, task_id=task.id, actor=actor)


async def update_task(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    payload: TaskUpdateRequest,
    actor: User,
) -> TaskDetailResponse:
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    for field in ("title", "instructions", "priority", "deadline", "location_id"):
        val = getattr(payload, field)
        if val is not None:
            setattr(task, field, val.strip() if isinstance(val, str) else val)
    await db.commit()
    return await get_task_detail(db, task_id=task.id, actor=actor)


async def assign_task(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    payload: TaskAssignRequest,
    actor: User,
    ip_address: str | None,
) -> TaskDetailResponse:
    role = actor.role.name if actor.role else ""
    if role == ROLE_SUPERVISOR and not await is_supervisor_task_assignment_allowed(db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisors are not permitted to assign tasks unless enabled by an administrator",
        )
    if role not in {ROLE_ADMIN, ROLE_SUPERVISOR}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Task assignment requires administrator or permitted supervisor privileges",
        )

    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)

    if task.status in {"completed", "cancelled"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Completed or cancelled tasks cannot be assigned or reassigned",
        )
    if payload.team_id is None and payload.assigned_to_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select an active field worker or team to update task assignment",
        )

    if payload.parent_campaign_id is not None and task.survey is not None:
        parent_campaign = await _resolve_and_validate_parent_campaign(
            db, survey=task.survey, requested_parent_id=payload.parent_campaign_id
        )
        task.parent_campaign_id = parent_campaign.id
        task.parent_campaign = parent_campaign

    prev_status = task.status
    prev_assigned_to_id = task.assigned_to_id
    if payload.team_id is not None:
        task.team_id = payload.team_id
    if payload.assigned_to_id is not None:
        worker = await _validate_active_worker(db, payload.assigned_to_id)
        task.assigned_to_id = worker.id
        task.assigned_to = worker
        if task.status in {"pending", "rejected"}:
            task.status = "assigned"

    db.add(
        TaskHistory(
            task_id=task.id,
            changed_by_id=actor.id,
            from_status=prev_status,
            to_status=task.status,
            note=payload.note or "Task assignment updated",
        )
    )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.assigned",
        resource_type="task",
        resource_id=str(task.id),
        metadata={"assigned_to_id": str(payload.assigned_to_id) if payload.assigned_to_id else None},
        ip_address=ip_address,
    )
    should_send_email = (
        payload.assigned_to_id is not None
        and task.assigned_to_id != prev_assigned_to_id
        and task.assigned_to is not None
    )
    if payload.assigned_to_id is not None and task.assigned_to_id != prev_assigned_to_id:
        await create_notification(
            db,
            user_id=task.assigned_to_id,
            notif_type="task_assigned",
            title="New Task Assigned",
            body=f"You have been assigned: {task.title}",
            link_url="/worker/tasks",
        )
    await db.commit()
    if should_send_email and task.assigned_to is not None:
        await _send_task_assignment_notification_email(
            db, task=task, actor=actor, worker=task.assigned_to, ip_address=ip_address
        )
        await db.commit()
    return await get_task_detail(db, task_id=task.id, actor=actor)


async def resend_task_assignment_notification(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> TaskDetailResponse:
    role = actor.role.name if actor.role else ""
    if role not in {ROLE_ADMIN, ROLE_SUPERVISOR}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Resending task notifications requires administrator or supervisor privileges",
        )
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    if task.assigned_to_id is None or task.assigned_to is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Task does not have an assigned field worker",
        )
    await _send_task_assignment_notification_email(
        db, task=task, actor=actor, worker=task.assigned_to, ip_address=ip_address
    )
    await db.commit()
    return await get_task_detail(db, task_id=task.id, actor=actor)


async def change_task_status(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    new_status: str,
    note: str | None,
    actor: User,
    ip_address: str | None,
) -> TaskDetailResponse:
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    role_name = actor.role.name if actor.role else ""
    validate_task_transition(task.status, new_status, role_name)

    prev = task.status
    task.status = new_status
    if new_status == "completed":
        task.completed_at = datetime.now(timezone.utc)
    if new_status in {"completed", "cancelled"}:
        from app.services.tracking_service import stop_active_sessions_for_task

        await stop_active_sessions_for_task(db, task_id=task.id, actor_id=actor.id)

    db.add(
        TaskHistory(
            task_id=task.id,
            changed_by_id=actor.id,
            from_status=prev,
            to_status=new_status,
            note=note,
        )
    )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.status_changed",
        resource_type="task",
        resource_id=str(task.id),
        metadata={"from": prev, "to": new_status},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_task_detail(db, task_id=task.id, actor=actor)


async def recommend_workers_for_task(
    db: AsyncSession,
    *,
    actor: User,
    team_id: uuid.UUID | None = None,
    location_id: uuid.UUID | None = None,
    priority: str = "medium",
) -> list[WorkerRecommendation]:
    worker_stmt = select(User).where(
        User.is_active.is_(True),
        User.deleted_at.is_(None),
    )
    all_users = list((await db.scalars(worker_stmt)).all())
    workers = [u for u in all_users if u.role and u.role.name == ROLE_FIELD_WORKER]

    # Filter to team members if team_id provided or if supervisor
    allowed_worker_ids: set[uuid.UUID] | None = None
    if team_id:
        allowed_worker_ids = set(
            (
                await db.scalars(
                    select(TeamMember.user_id).where(
                        TeamMember.team_id == team_id, TeamMember.is_active.is_(True)
                    )
                )
            ).all()
        )
    elif actor.role and actor.role.name == ROLE_SUPERVISOR:
        sup_teams = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        if sup_teams:
            allowed_worker_ids = set(
                (
                    await db.scalars(
                        select(TeamMember.user_id).where(
                            TeamMember.team_id.in_(sup_teams), TeamMember.is_active.is_(True)
                        )
                    )
                ).all()
            )
        else:
            allowed_worker_ids = set()

    if allowed_worker_ids is not None:
        workers = [w for w in workers if w.id in allowed_worker_ids]

    target_loc = None
    if location_id:
        target_loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == location_id))

    recommendations: list[WorkerRecommendation] = []
    for w in workers:
        active_count = int(
            (
                await db.scalar(
                    select(func.count(Task.id)).where(
                        Task.assigned_to_id == w.id,
                        Task.status.in_(["assigned", "accepted", "in_progress"]),
                    )
                )
            )
            or 0
        )
        completed_count = int(
            (
                await db.scalar(
                    select(func.count(Task.id)).where(
                        Task.assigned_to_id == w.id,
                        Task.status == "completed",
                    )
                )
            )
            or 0
        )

        from app.models.response import SurveyResponse

        avg_quality = await db.scalar(
            select(func.avg(SurveyResponse.quality_score)).where(
                SurveyResponse.worker_id == w.id,
                SurveyResponse.quality_score.is_not(None),
                SurveyResponse.status != "draft",
            )
        )

        score = max(0.0, 100.0 - active_count * 15.0)
        reasons = [f"Active workload: {active_count} tasks"]
        if active_count == 0:
            reasons.append("Immediately available")
        if priority in ("high", "urgent") and active_count <= 2:
            score += 10.0
            reasons.append("Capacity available for high-priority assignment")
        if completed_count > 0:
            score += min(15.0, completed_count * 3.0)
            reasons.append(f"Completed tasks: {completed_count}")
        if avg_quality is not None:
            avg_q = round(float(avg_quality), 1)
            score += round((avg_q - 50.0) * 0.2, 1)
            reasons.append(f"Avg quality score: {avg_q}/100")

        dist_km = None
        if target_loc:
            # Check latest authorized GPS from responses or tracking updates when available
            latest_resp = await db.scalar(
                select(SurveyResponse)
                .where(
                    SurveyResponse.worker_id == w.id,
                    SurveyResponse.gps_latitude.is_not(None),
                    SurveyResponse.gps_longitude.is_not(None),
                )
                .order_by(SurveyResponse.created_at.desc())
            )
            worker_lat = latest_resp.gps_latitude if latest_resp else None
            worker_lng = latest_resp.gps_longitude if latest_resp else None

            if worker_lat is None or worker_lng is None:
                from app.models.tracking import LocationUpdate, TrackingSession

                latest_ping = await db.scalar(
                    select(LocationUpdate)
                    .join(TrackingSession, LocationUpdate.session_id == TrackingSession.id)
                    .where(
                        TrackingSession.worker_id == w.id,
                        TrackingSession.consent_given.is_(True),
                    )
                    .order_by(LocationUpdate.recorded_at.desc())
                )
                if latest_ping:
                    worker_lat = latest_ping.latitude
                    worker_lng = latest_ping.longitude

            if worker_lat is not None and worker_lng is not None:
                dist_km = round(
                    haversine_km(
                        target_loc.latitude,
                        target_loc.longitude,
                        worker_lat,
                        worker_lng,
                    ),
                    2,
                )
                score += max(0.0, 25.0 - dist_km)
                reasons.append(f"Approx. {dist_km} km from survey zone")

        recommendations.append(
            WorkerRecommendation(
                worker_id=w.id,
                full_name=w.full_name,
                email=w.email,
                active_task_count=active_count,
                distance_km=dist_km,
                score=round(score, 1),
                reasons=reasons,
            )
        )

    recommendations.sort(key=lambda r: r.score, reverse=True)
    return recommendations[:10]
