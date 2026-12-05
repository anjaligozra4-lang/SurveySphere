from datetime import datetime, timedelta, timezone
import math
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.audit import AuditLog, SystemSetting
from app.models.email_outbox import EmailOutbox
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
from app.services.email_outbox_service import enqueue_email
from app.services.notification_service import create_notification

settings = get_settings()

ALLOWED_TASK_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"assigned", "cancelled"},
    "assigned": {"accepted", "in_progress", "paused", "assigned", "cancelled"},
    "accepted": {"in_progress", "paused", "assigned", "cancelled"},
    "in_progress": {"submitted", "paused", "assigned", "cancelled"},
    "paused": {"assigned", "accepted", "in_progress", "cancelled"},
    "submitted": {"under_review", "completed", "rejected"},
    "under_review": {"completed", "rejected", "in_progress"},
    "rejected": {"in_progress", "assigned", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}

WORKER_ALLOWED_TARGETS = {"accepted", "in_progress", "paused", "submitted"}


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
    assignment_group_worker_ids: list[uuid.UUID] | None = None,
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
        assignment_group_worker_ids=assignment_group_worker_ids or [],
        team_id=task.team_id,
        team_name=task.team.name if task.team else None,
        assigned_to_id=task.assigned_to_id,
        assigned_to_name=assigned_to.full_name if assigned_to else None,
        assigned_to_email=getattr(assigned_to, "email", None) if assigned_to else None,
        location_id=task.location_id,
        location_name=location.name if location else None,
        location_state=getattr(location, "state", None) if location else None,
        location_district=getattr(location, "district", None) if location else None,
        location_constituency=getattr(location, "constituency", None) if location else None,
        location_latitude=location.latitude if location else None,
        location_longitude=location.longitude if location else None,
        location_radius_meters=location.radius_meters if location else None,
        location_boundary_geojson=getattr(location, "boundary_geojson", None) if location else None,
        title=task.title,
        instructions=task.instructions,
        priority=task.priority,
        status=task.status,
        assignment_group_id=getattr(task, "assignment_group_id", None),
        start_at=getattr(task, "start_at", None),
        assigned_at=getattr(task, "assigned_at", None),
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
    outbox_rows = []
    if isinstance(db, AsyncSession):
        outbox_rows = list(
            (
                await db.scalars(
                    select(EmailOutbox)
                    .where(
                        EmailOutbox.task_id.in_(task_ids),
                        EmailOutbox.event_type == "task_assigned",
                    )
                    .order_by(EmailOutbox.created_at.desc())
                )
            ).all()
        )
    outbox_keys: set[str] = set()
    for row in outbox_rows:
        key = str(row.task_id)
        if key in outbox_keys:
            continue
        outbox_keys.add(key)
        out[key] = (
            ("sent", None)
            if row.status == "sent"
            else ("failed", row.last_error)
            if row.status == "failed"
            else ("pending", None)
        )
    return out


async def _send_task_assignment_notification_email(
    db: AsyncSession,
    *,
    task: Task,
    actor: User,
    worker: User,
    ip_address: str | None,
    force_resend: bool = False,
) -> tuple[bool, str | None]:
    _, campaign_title = _resolve_task_parent_campaign(task)
    survey_title = task.survey.title if getattr(task, "survey", None) else "Survey"
    location = getattr(task, "location", None)
    if location is None and task.location_id is not None:
        location = await db.scalar(
            select(SurveyLocation).where(SurveyLocation.id == task.location_id)
        )
    event_time = getattr(task, "assigned_at", None) or task.created_at
    event_key = f"assignment:{task.id}:{worker.id}:{event_time.isoformat()}"
    if force_resend:
        event_key = f"{event_key}:resend:{uuid.uuid4()}"
    area_parts = [
        getattr(location, "name", None),
        getattr(location, "constituency", None),
        getattr(location, "district", None),
        getattr(location, "state", None),
    ]
    task_link = f"{settings.FRONTEND_URL.rstrip('/')}/worker/tasks/{task.id}/conduct"
    body = "\n".join(
        [
            f"Hello {worker.full_name},",
            "",
            "A new field survey task has been assigned to you.",
            f"Assigned by: {getattr(actor, 'full_name', None) or actor.email}",
            f"Campaign: {campaign_title or survey_title}",
            f"Survey/questionnaire: {survey_title}",
            f"Task: {task.title}",
            f"Assigned area: {', '.join(part for part in area_parts if part) or 'Not specified'}",
            f"Assignment date: {event_time.strftime('%Y-%m-%d %H:%M UTC')}",
            f"Start date: {task.start_at.strftime('%Y-%m-%d %H:%M UTC') if getattr(task, 'start_at', None) else 'Not specified'}",
            f"Deadline: {task.deadline.strftime('%Y-%m-%d %H:%M UTC') if task.deadline else 'Not specified'}",
            f"Instructions: {task.instructions or 'Open SurveySphere to review the task.'}",
            "",
            "Sign in securely to open your assigned task:",
            task_link,
        ]
    )
    await enqueue_email(
        db,
        event_key=event_key,
        event_type="task_assigned",
        recipient_user_id=worker.id,
        task_id=task.id,
        recipient_email=worker.email,
        subject=f"New Survey Task Assigned — {settings.APP_NAME}",
        body=body,
    )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.assignment_email_queued",
        resource_type="task",
        resource_id=str(task.id),
        metadata={
            "recipient_user_id": str(worker.id),
            "status": "pending",
        },
        ip_address=ip_address,
    )
    return True, None


async def _schedule_task_reminders(
    db: AsyncSession, *, task: Task, worker: User
) -> None:
    assigned_at = getattr(task, "assigned_at", None) or task.created_at
    assignment_key = assigned_at.isoformat()
    revision = uuid.uuid4()
    now = datetime.now(timezone.utc)
    start_at = getattr(task, "start_at", None)
    if start_at and start_at > now:
        await _queue_task_email(
            db,
            task=task,
            worker=worker,
            event_type="task_start_reminder",
            event_key=f"start-reminder:{task.id}:{worker.id}:{assignment_key}:{revision}",
            event_note="Your assigned fieldwork is scheduled to start soon.",
            available_at=max(now, start_at - timedelta(hours=settings.TASK_START_REMINDER_HOURS)),
        )
    if task.deadline and task.deadline > now:
        await _queue_task_email(
            db,
            task=task,
            worker=worker,
            event_type="task_deadline_reminder",
            event_key=f"deadline-reminder:{task.id}:{worker.id}:{assignment_key}:{revision}",
            event_note="Your assigned survey task deadline is approaching.",
            available_at=max(now, task.deadline - timedelta(hours=settings.TASK_DEADLINE_REMINDER_HOURS)),
        )


async def _queue_task_email(
    db: AsyncSession,
    *,
    task: Task,
    worker: User,
    event_type: str,
    event_key: str,
    event_note: str,
    available_at: datetime | None = None,
) -> None:
    _, campaign_title = _resolve_task_parent_campaign(task)
    survey_title = task.survey.title if getattr(task, "survey", None) else "Survey"
    location = getattr(task, "location", None)
    if location is None and task.location_id is not None:
        location = await db.scalar(
            select(SurveyLocation).where(SurveyLocation.id == task.location_id)
        )
    area_parts = [
        getattr(location, "name", None),
        getattr(location, "constituency", None),
        getattr(location, "district", None),
        getattr(location, "state", None),
    ]
    event_subjects = {
        "task_updated": "Survey Task Updated",
        "task_reassigned": "Survey Task Assignment Changed",
        "task_cancelled": "Survey Task Cancelled",
        "task_started": "Survey Task Started",
        "task_submitted": "Survey Submission Received",
        "task_completed": "Survey Task Completed",
        "task_paused": "Survey Task Paused",
        "task_start_reminder": "Upcoming Survey Task",
        "task_deadline_reminder": "Survey Deadline Reminder",
        "response_approved": "Survey Response Approved",
        "response_rejected": "Survey Response Requires Review",
        "response_correction_requested": "Survey Correction Requested",
    }
    task_link = f"{settings.FRONTEND_URL.rstrip('/')}/worker/tasks/{task.id}/conduct"
    body = "\n".join(
        [
            f"Hello {worker.full_name},",
            "",
            event_note,
            f"Task: {task.title}",
            f"Campaign: {campaign_title or survey_title}",
            f"Survey/questionnaire: {survey_title}",
            f"Assigned area: {', '.join(part for part in area_parts if part) or 'Not specified'}",
            f"Start date: {getattr(task, 'start_at', None).strftime('%Y-%m-%d %H:%M UTC') if getattr(task, 'start_at', None) else 'Not specified'}",
            f"Deadline: {task.deadline.strftime('%Y-%m-%d %H:%M UTC') if task.deadline else 'Not specified'}",
            f"Instructions: {task.instructions or 'Open SurveySphere to review the task.'}",
            "",
            "Sign in securely to view the task:",
            task_link,
        ]
    )
    await enqueue_email(
        db,
        event_key=event_key,
        event_type=event_type,
        recipient_user_id=worker.id,
        task_id=task.id,
        recipient_email=worker.email,
        subject=f"{event_subjects.get(event_type, 'Survey Task Update')} — {settings.APP_NAME}",
        body=body,
        available_at=available_at,
    )


async def notify_task_worker_event(
    db: AsyncSession,
    *,
    task: Task,
    worker: User,
    event_type: str,
    event_note: str,
    event_key: str,
    available_at: datetime | None = None,
) -> None:
    await create_notification(
        db,
        user_id=worker.id,
        notif_type=event_type,
        title=event_type.replace("_", " ").title(),
        body=event_note,
        link_url=f"/worker/tasks/{task.id}/conduct",
    )
    await _queue_task_email(
        db,
        task=task,
        worker=worker,
        event_type=event_type,
        event_key=event_key,
        event_note=event_note,
        available_at=available_at,
    )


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
    group_worker_ids: dict[uuid.UUID, list[uuid.UUID]] = {}
    if role in {ROLE_ADMIN, ROLE_SUPERVISOR}:
        group_ids = {t.assignment_group_id for t in rows if t.assignment_group_id is not None}
        if group_ids:
            grouped = list(
                (
                    await db.execute(
                        select(Task.assignment_group_id, Task.assigned_to_id).where(
                            Task.assignment_group_id.in_(group_ids),
                            Task.status.not_in(["cancelled", "completed"]),
                            Task.assigned_to_id.is_not(None),
                        )
                    )
                ).all()
            )
            for group_id, worker_id in grouped:
                if group_id is not None and worker_id is not None:
                    group_worker_ids.setdefault(group_id, []).append(worker_id)
    return [
        _serialize_task(
            t,
            notification_status=notif_map.get(str(t.id), ("pending", None))[0],
            notification_error=notif_map.get(str(t.id), ("pending", None))[1],
            assignment_group_worker_ids=(
                group_worker_ids.get(t.assignment_group_id, [])
                if t.assignment_group_id is not None
                else ([t.assigned_to_id] if t.assigned_to_id else [])
            )
            if role in {ROLE_ADMIN, ROLE_SUPERVISOR}
            else [],
        )
        for t in rows
    ]


async def get_task_detail(
    db: AsyncSession, *, task_id: uuid.UUID, actor: User
) -> TaskDetailResponse:
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    role = actor.role.name if actor.role else ""
    notif_map = await _load_task_notification_statuses(db, [task.id])
    notif_status, notif_error = notif_map.get(str(task.id), ("pending", None))
    summary = _serialize_task(
        task,
        notification_status=notif_status,
        notification_error=notif_error,
        assignment_group_worker_ids=(
            list(
                (
                    await db.scalars(
                        select(Task.assigned_to_id).where(
                            Task.assignment_group_id == task.assignment_group_id,
                            Task.status.not_in(["cancelled", "completed"]),
                            Task.assigned_to_id.is_not(None),
                        )
                    )
                ).all()
            )
            if role in {ROLE_ADMIN, ROLE_SUPERVISOR}
            and getattr(task, "assignment_group_id", None)
            else ([task.assigned_to_id] if role in {ROLE_ADMIN, ROLE_SUPERVISOR} and task.assigned_to_id else [])
        ),
    )
    notification_history = []
    if isinstance(db, AsyncSession):
        notification_rows = list(
            (
                await db.scalars(
                    select(EmailOutbox)
                    .where(EmailOutbox.task_id == task.id)
                    .order_by(EmailOutbox.created_at.desc())
                    .limit(50)
                )
            ).all()
        )
        notification_history = [
            {
                "event_type": row.event_type,
                "status": row.status,
                "attempts": row.attempts,
                "available_at": row.available_at,
                "sent_at": row.sent_at,
                "last_error": row.last_error,
            }
            for row in notification_rows
        ]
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
        notification_history=notification_history,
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
    worker_ids = list(payload.assigned_to_ids)
    if payload.assigned_to_id is not None and payload.assigned_to_id not in worker_ids:
        worker_ids.append(payload.assigned_to_id)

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
        if worker_ids and not await is_supervisor_task_assignment_allowed(db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisors are not permitted to assign tasks unless enabled by an administrator",
            )

    workers: list[User] = []
    for worker_id in worker_ids:
        workers.append(await _validate_active_worker(db, worker_id))

    if payload.location_id is not None:
        loc_exists = await db.scalar(
            select(SurveyLocation.id).where(SurveyLocation.id == payload.location_id)
        )
        if loc_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected survey area/location was not found",
            )

    initial_status = "assigned" if workers else "pending"
    assignment_group_id = uuid.uuid4() if len(workers) > 1 else None
    assigned_at = datetime.now(timezone.utc) if workers else None
    created_tasks: list[Task] = []
    targets: list[User | None] = workers or [None]
    for worker in targets:
        task = Task(
            survey_id=survey.id,
            parent_campaign_id=parent_campaign.id,
            survey_version_id=published_version.id,
            team_id=payload.team_id,
            assigned_to_id=worker.id if worker else None,
            assigned_by_id=actor.id,
            assignment_group_id=assignment_group_id,
            location_id=payload.location_id,
            title=payload.title.strip(),
            instructions=payload.instructions,
            priority=payload.priority,
            status=initial_status,
            start_at=payload.start_at,
            assigned_at=assigned_at,
            deadline=payload.deadline,
        )
        db.add(task)
        await db.flush()
        created_tasks.append(task)
        db.add(
            TaskHistory(
                task_id=task.id,
                changed_by_id=actor.id,
                from_status=None,
                to_status=initial_status,
                note="Task created and assigned" if worker else "Task created",
            )
        )
        await record_audit_log(
            db,
            actor_id=actor.id,
            action="tasks.created",
            resource_type="task",
            resource_id=str(task.id),
            metadata={"assignment_group_id": str(assignment_group_id) if assignment_group_id else None},
            ip_address=ip_address,
        )
        if worker is not None:
            await create_notification(
                db,
                user_id=worker.id,
                notif_type="task_assigned",
                title="New Task Assigned",
                body=f"You have been assigned: {task.title}",
                link_url=f"/worker/tasks/{task.id}/conduct",
            )
            await _send_task_assignment_notification_email(
                db, task=task, actor=actor, worker=worker, ip_address=ip_address
            )
            await _schedule_task_reminders(db, task=task, worker=worker)
    await db.commit()
    return await get_task_detail(db, task_id=created_tasks[0].id, actor=actor)


async def update_task(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    payload: TaskUpdateRequest,
    actor: User,
) -> TaskDetailResponse:
    task = await _load_task(db, task_id)
    await _authorize_task_scope(db, task, actor)
    if task.status in {"completed", "cancelled"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Completed or cancelled tasks cannot be edited",
        )
    tasks = [task]
    if task.assignment_group_id is not None:
        tasks = list(
            (
                await db.scalars(
                    select(Task).where(
                        Task.assignment_group_id == task.assignment_group_id,
                        Task.status.not_in(["cancelled", "completed"]),
                    )
                )
            ).all()
        )
    fields = ("title", "instructions", "priority", "start_at", "deadline", "location_id")
    changes = {
        field: getattr(payload, field)
        for field in fields
        if getattr(payload, field) is not None
    }
    changed = False
    for grouped_task in tasks:
        for field, value in changes.items():
            normalized = value.strip() if isinstance(value, str) else value
            if getattr(grouped_task, field) != normalized:
                setattr(grouped_task, field, normalized)
                changed = True
    if changed:
        db.add(
            TaskHistory(
                task_id=task.id,
                changed_by_id=actor.id,
                from_status=task.status,
                to_status=task.status,
                note="Task details updated",
            )
        )
        await record_audit_log(
            db,
            actor_id=actor.id,
            action="tasks.updated",
            resource_type="task",
            resource_id=str(task.id),
            metadata={"fields": sorted(changes)},
        )
        task_ids = [item.id for item in tasks]
        await db.execute(
            update(EmailOutbox)
            .where(
                EmailOutbox.task_id.in_(task_ids),
                EmailOutbox.status == "pending",
                EmailOutbox.event_type.in_(
                    ["task_start_reminder", "task_deadline_reminder"]
                ),
            )
            .values(status="cancelled")
        )
        for grouped_task in tasks:
            worker = grouped_task.assigned_to
            if worker is None:
                continue
            await notify_task_worker_event(
                db,
                task=grouped_task,
                worker=worker,
                event_type="task_updated",
                event_note="The task area, dates, instructions, or details have been updated.",
                event_key=f"task-updated:{grouped_task.id}:{uuid.uuid4()}",
            )
            await _schedule_task_reminders(db, task=grouped_task, worker=worker)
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
    selection_provided = payload.assigned_to_ids is not None or payload.assigned_to_id is not None
    desired_ids = payload.assigned_to_ids
    if desired_ids is None:
        desired_ids = [payload.assigned_to_id] if payload.assigned_to_id else []
    elif payload.assigned_to_id and payload.assigned_to_id not in desired_ids:
        desired_ids = [*desired_ids, payload.assigned_to_id]
    parent_campaign = None
    parent_changed = False
    if payload.parent_campaign_id is not None and task.survey is not None:
        parent_campaign = await _resolve_and_validate_parent_campaign(
            db, survey=task.survey, requested_parent_id=payload.parent_campaign_id
        )
        parent_changed = task.parent_campaign_id != parent_campaign.id
        task.parent_campaign_id = parent_campaign.id
        task.parent_campaign = parent_campaign

    team_changed = payload.team_id is not None and task.team_id != payload.team_id
    if payload.team_id is not None:
        task.team_id = payload.team_id
    group_id = getattr(task, "assignment_group_id", None) or task.id
    task.assignment_group_id = group_id
    group_tasks = list(
        (
            await db.scalars(
                select(Task).where(Task.assignment_group_id == group_id)
            )
        ).all()
    )
    if task not in group_tasks:
        group_tasks.append(task)
    previous_active_worker_ids = {
        row.assigned_to_id
        for row in group_tasks
        if row.assigned_to_id is not None and row.status not in {"cancelled", "completed"}
    }
    if not selection_provided:
        desired_ids = [
            row.assigned_to_id
            for row in group_tasks
            if row.assigned_to_id is not None and row.status != "cancelled"
        ]
    if payload.team_id is None and not desired_ids and task.team_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select an active field worker or team to update task assignment",
        )
    workers = {
        worker_id: await _validate_active_worker(db, worker_id)
        for worker_id in desired_ids
    }

    for row in group_tasks:
        if row.assigned_to_id is None or row.assigned_to_id in workers:
            row.team_id = task.team_id
            if parent_changed:
                row.parent_campaign_id = task.parent_campaign_id
                row.parent_campaign = parent_campaign

    for row in group_tasks:
        worker_id = row.assigned_to_id
        if worker_id is None or worker_id in workers or row.status in {"cancelled", "completed"}:
            continue
        previous_status = row.status
        row.status = "cancelled"
        row.completed_at = None
        await db.execute(
            update(EmailOutbox)
            .where(
                EmailOutbox.task_id == row.id,
                EmailOutbox.status == "pending",
                EmailOutbox.event_type.in_(
                    ["task_start_reminder", "task_deadline_reminder"]
                ),
            )
            .values(status="cancelled")
        )
        db.add(
            TaskHistory(
                task_id=row.id,
                changed_by_id=actor.id,
                from_status=previous_status,
                to_status="cancelled",
                note=payload.note or "Assignment removed",
            )
        )
        previous_worker = row.assigned_to
        if previous_worker is not None:
            await notify_task_worker_event(
                db,
                task=row,
                worker=previous_worker,
                event_type="task_cancelled",
                event_note="This assignment has been cancelled or reassigned by an administrator.",
                event_key=f"task-cancelled:{row.id}:{uuid.uuid4()}",
            )

    newly_assigned_task_ids: set[uuid.UUID] = set()
    for worker_id, worker in workers.items():
        existing = next(
            (row for row in group_tasks if row.assigned_to_id == worker_id), None
        )
        if existing is not None and existing.status != "cancelled":
            continue
        previous_status = existing.status if existing is not None else None
        if existing is None:
            if task.assigned_to_id is None and not any(
                row.assigned_to_id is not None for row in group_tasks
            ):
                existing = task
                existing.assigned_to_id = worker.id
                existing.assignment_group_id = group_id
                existing.status = "assigned"
                existing.assigned_by_id = actor.id
                existing.assigned_at = datetime.now(timezone.utc)
            else:
                existing = Task(
                    survey_id=task.survey_id,
                    survey=task.survey,
                    parent_campaign_id=getattr(task, "parent_campaign_id", None),
                    parent_campaign=getattr(task, "parent_campaign", None),
                    survey_version_id=task.survey_version_id,
                    team_id=task.team_id,
                    team=task.team,
                    assigned_to_id=worker.id,
                    assigned_by_id=actor.id,
                    assignment_group_id=group_id,
                    location_id=task.location_id,
                    location=task.location,
                    title=task.title,
                    instructions=task.instructions,
                    priority=task.priority,
                    status="assigned",
                    start_at=getattr(task, "start_at", None),
                    assigned_at=datetime.now(timezone.utc),
                    deadline=task.deadline,
                )
                db.add(existing)
                await db.flush()
                group_tasks.append(existing)
        else:
            existing.status = "assigned"
            existing.assigned_by_id = actor.id
            existing.assigned_at = datetime.now(timezone.utc)
            existing.completed_at = None
        existing.assigned_to = worker
        newly_assigned_task_ids.add(existing.id)
        db.add(
            TaskHistory(
                task_id=existing.id,
                changed_by_id=actor.id,
                from_status=previous_status,
                to_status="assigned",
                note=payload.note or "Task assigned",
            )
        )
        await create_notification(
            db,
            user_id=worker.id,
            notif_type="task_assigned",
            title="New Task Assigned",
            body=f"You have been assigned: {existing.title}",
            link_url=f"/worker/tasks/{existing.id}/conduct",
        )
        await _send_task_assignment_notification_email(
            db, task=existing, actor=actor, worker=worker, ip_address=ip_address
        )
        await _schedule_task_reminders(db, task=existing, worker=worker)

    active_rows = [
        row for row in group_tasks if row.status not in {"cancelled", "completed"}
    ]
    for row in active_rows:
        row.assignment_group_id = group_id
        if (
            (parent_changed or team_changed)
            and row.assigned_to_id in previous_active_worker_ids
            and row.id not in newly_assigned_task_ids
            and row.assigned_to is not None
        ):
            await notify_task_worker_event(
                db,
                task=row,
                worker=row.assigned_to,
                event_type="task_updated",
                event_note="The team or campaign details for your assignment have changed.",
                event_key=f"task-assignment-updated:{row.id}:{uuid.uuid4()}",
            )
            db.add(
                TaskHistory(
                    task_id=row.id,
                    changed_by_id=actor.id,
                    from_status=row.status,
                    to_status=row.status,
                    note="Team or campaign details updated",
                )
            )
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tasks.assigned",
        resource_type="task",
        resource_id=str(task.id),
        metadata={
            "assignment_group_id": str(group_id),
            "assigned_to_ids": [str(worker_id) for worker_id in desired_ids],
            "team_id": str(task.team_id) if task.team_id else None,
            "parent_campaign_id": (
                str(getattr(task, "parent_campaign_id", None))
                if getattr(task, "parent_campaign_id", None)
                else None
            ),
            "team_changed": team_changed,
            "parent_campaign_changed": parent_changed,
        },
        ip_address=ip_address,
    )
    await db.commit()
    return await get_task_detail(
        db, task_id=active_rows[0].id if active_rows else task.id, actor=actor
    )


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
        db,
        task=task,
        actor=actor,
        worker=task.assigned_to,
        ip_address=ip_address,
        force_resend=True,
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
    if new_status in {"paused", "submitted", "under_review", "completed", "cancelled"}:
        from app.services.tracking_service import stop_active_sessions_for_task

        await stop_active_sessions_for_task(
            db, task_id=task.id, actor_id=actor.id, task_status=new_status
        )
    if new_status in {"paused", "completed", "cancelled", "submitted"}:
        await db.execute(
            update(EmailOutbox)
            .where(
                EmailOutbox.task_id == task.id,
                EmailOutbox.status == "pending",
                EmailOutbox.event_type.in_(
                    ["task_start_reminder", "task_deadline_reminder"]
                ),
            )
            .values(status="cancelled")
        )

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
    worker = task.assigned_to
    event_types = {
        "in_progress": ("task_started", "Your assigned fieldwork is now active."),
        "paused": ("task_paused", "Your task is paused. Location tracking has stopped."),
        "cancelled": ("task_cancelled", "Your task assignment has been cancelled."),
        "submitted": ("task_submitted", "Your task submission has been recorded."),
        "completed": ("task_completed", "Your task has been marked complete."),
    }
    if worker is not None and new_status in event_types:
        event_type, event_note = event_types[new_status]
        await notify_task_worker_event(
            db,
            task=task,
            worker=worker,
            event_type=event_type,
            event_note=event_note,
            event_key=f"task-status:{task.id}:{uuid.uuid4()}",
        )
    if new_status in {"submitted", "completed", "rejected"}:
        await create_notification(
            db,
            user_id=task.assigned_by_id,
            notif_type=f"task_{new_status}",
            title=f"Task {new_status.replace('_', ' ').title()}",
            body=f"{task.title} was marked {new_status.replace('_', ' ')}.",
            link_url="/admin/tasks",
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
                        Task.status.in_(["assigned", "accepted", "in_progress", "paused"]),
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
