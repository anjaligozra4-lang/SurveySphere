import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import (
    get_current_user,
    require_field_worker,
    require_supervisor_or_admin,
)
from app.models.user import User
from app.schemas.auth import MessageResponse
from app.schemas.surveys import SurveyVersionDetail
from app.schemas.tasks import (
    TaskAssignRequest,
    TaskAssignmentPermissionsResponse,
    TaskAssistanceRequest,
    TaskCreateRequest,
    TaskDetailResponse,
    TaskStatusUpdateRequest,
    TaskSummary,
    TaskUpdateRequest,
    WorkerRecommendation,
)
from app.services import survey_service, task_service
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification

router = APIRouter(prefix="/tasks", tags=["Tasks"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("/permissions", response_model=TaskAssignmentPermissionsResponse)
async def get_task_permissions(
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskAssignmentPermissionsResponse:
    return await task_service.get_task_permissions(db, actor=actor)


@router.get("/recommendations", response_model=list[WorkerRecommendation])
async def get_recommendations(
    team_id: uuid.UUID | None = Query(default=None),
    location_id: uuid.UUID | None = Query(default=None),
    priority: str = Query(default="medium"),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[WorkerRecommendation]:
    return await task_service.recommend_workers_for_task(
        db, actor=actor, team_id=team_id, location_id=location_id, priority=priority
    )


@router.get("", response_model=list[TaskSummary])
async def list_tasks(
    status_filter: str | None = Query(default=None, alias="status"),
    survey_id: uuid.UUID | None = Query(default=None),
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskSummary]:
    return await task_service.list_tasks(
        db, actor=actor, status_filter=status_filter, survey_id=survey_id
    )


@router.post("", response_model=TaskDetailResponse, status_code=201)
async def create_task(
    payload: TaskCreateRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.create_task(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.get("/{task_id}", response_model=TaskDetailResponse)
async def get_task(
    task_id: uuid.UUID,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.get_task_detail(db, task_id=task_id, actor=actor)


@router.get("/{task_id}/form", response_model=SurveyVersionDetail)
async def get_task_survey_form(
    task_id: uuid.UUID,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SurveyVersionDetail:
    task = await task_service._load_task(db, task_id)
    await task_service._authorize_task_scope(db, task, actor)
    version = await survey_service._load_version(db, task.survey_version_id)
    return survey_service._serialize_version(version)


@router.patch("/{task_id}", response_model=TaskDetailResponse)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdateRequest,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.update_task(db, task_id=task_id, payload=payload, actor=actor)


@router.post("/{task_id}/assign", response_model=TaskDetailResponse)
async def assign_task(
    task_id: uuid.UUID,
    payload: TaskAssignRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.assign_task(
        db, task_id=task_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{task_id}/resend-notification", response_model=TaskDetailResponse)
async def resend_task_notification(
    task_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.resend_task_assignment_notification(
        db, task_id=task_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{task_id}/status", response_model=TaskDetailResponse)
async def update_task_status(
    task_id: uuid.UUID,
    payload: TaskStatusUpdateRequest,
    request: Request,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskDetailResponse:
    return await task_service.change_task_status(
        db,
        task_id=task_id,
        new_status=payload.status,
        note=payload.note,
        actor=actor,
        ip_address=_client_ip(request),
    )


@router.post("/{task_id}/request-assistance", response_model=MessageResponse)
async def request_assistance(
    task_id: uuid.UUID,
    payload: TaskAssistanceRequest,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    task = await task_service._load_task(db, task_id)
    await task_service._authorize_task_scope(db, task, worker)
    await record_audit_log(
        db,
        actor_id=worker.id,
        action="tasks.assistance_requested",
        resource_type="task",
        resource_id=str(task.id),
        metadata={"message": payload.message},
        ip_address=_client_ip(request),
    )
    await create_notification(
        db,
        user_id=task.assigned_by_id,
        notif_type="assistance_requested",
        title=f"Assistance Requested: {task.title}",
        body=f"{worker.full_name}: {payload.message}",
        link_url="/supervisor/tasks",
    )
    await db.commit()
    return MessageResponse(message="Assistance request sent to your supervisor.")
