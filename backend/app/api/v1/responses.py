import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import (
    get_current_user,
    require_field_worker,
    require_supervisor_or_admin,
)
from app.models.user import User
from app.schemas.responses import (
    AttachmentOut,
    OfflineSyncBatchRequest,
    OfflineSyncBatchResponse,
    ResponseDraftRequest,
    ResponseReviewRequest,
    ResponseSubmitPayload,
    SurveyResponseOut,
)
from app.services import quality_service, response_service

router = APIRouter(prefix="/responses", tags=["Responses"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("", response_model=list[SurveyResponseOut])
async def list_responses(
    status_filter: str | None = Query(default=None, alias="status"),
    task_id: uuid.UUID | None = Query(default=None),
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SurveyResponseOut]:
    return await response_service.list_responses(
        db, actor=actor, status_filter=status_filter, task_id=task_id
    )


@router.post("/draft", response_model=SurveyResponseOut)
async def save_draft(
    payload: ResponseDraftRequest,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> SurveyResponseOut:
    return await response_service.save_response_draft(db, payload=payload, worker=worker)


@router.post("/{response_id}/submit", response_model=SurveyResponseOut)
async def submit_response(
    response_id: uuid.UUID,
    payload: ResponseSubmitPayload,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> SurveyResponseOut:
    return await response_service.submit_response(
        db,
        response_id=response_id,
        payload=payload,
        worker=worker,
        ip_address=_client_ip(request),
    )


@router.post("/sync-batch", response_model=OfflineSyncBatchResponse)
async def sync_offline_batch(
    payload: OfflineSyncBatchRequest,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> OfflineSyncBatchResponse:
    return await response_service.sync_offline_batch(
        db, payload=payload, worker=worker, ip_address=_client_ip(request)
    )


@router.post("/{response_id}/review", response_model=SurveyResponseOut)
async def review_response(
    response_id: uuid.UUID,
    payload: ResponseReviewRequest,
    request: Request,
    reviewer: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyResponseOut:
    updated = await quality_service.review_survey_response(
        db,
        response_id=response_id,
        decision=payload.decision,
        reason=payload.reason,
        correction_notes=payload.correction_notes,
        reviewer=reviewer,
        ip_address=_client_ip(request),
    )
    return response_service.serialize_response(updated)


@router.get("/{response_id}", response_model=SurveyResponseOut)
async def get_response(
    response_id: uuid.UUID,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SurveyResponseOut:
    return await response_service.get_response_detail(
        db, response_id=response_id, actor=actor
    )


@router.post("/{response_id}/attachments", response_model=AttachmentOut, status_code=201)
async def upload_attachment(
    response_id: uuid.UUID,
    question_id: uuid.UUID | None = Form(default=None),
    file: UploadFile = File(...),
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> AttachmentOut:
    return await response_service.upload_response_attachment(
        db, response_id=response_id, question_id=question_id, file=file, worker=worker
    )
