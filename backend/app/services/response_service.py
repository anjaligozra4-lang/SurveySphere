from datetime import datetime, timezone
from pathlib import Path
import uuid

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.quality import ResponseReview
from app.models.response import Attachment, ResponseAnswer, SurveyResponse
from app.models.survey import Question, SurveyAssignment, SurveyLocation, SurveyVersion
from app.models.task import Task, TaskHistory
from app.models.team import Team
from app.models.user import User
from app.schemas.responses import (
    AnswerInput,
    AttachmentOut,
    OfflineSyncBatchRequest,
    OfflineSyncBatchResponse,
    OfflineSyncItemResult,
    QualityFlagOut,
    ResponseAnswerOut,
    ResponseDraftRequest,
    ResponseReviewOut,
    ResponseSubmitPayload,
    SurveyResponseOut,
)
from app.services.audit_service import record_audit_log
from app.services.quality_service import evaluate_response_quality
from app.services.task_service import notify_task_worker_event
from app.services.tracking_service import _point_in_geojson_polygon, haversine_km
from app.services.notification_service import create_notification

settings = get_settings()

ALLOWED_UPLOAD_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".pdf",
    ".doc",
    ".docx",
    ".csv",
    ".xlsx",
}


def serialize_response(resp: SurveyResponse) -> SurveyResponseOut:
    return SurveyResponseOut(
        id=resp.id,
        idempotency_key=resp.idempotency_key,
        task_id=resp.task_id,
        task_title=resp.task.title if resp.task else None,
        survey_version_id=resp.survey_version_id,
        worker_id=resp.worker_id,
        worker_name=resp.worker.full_name if resp.worker else None,
        status=resp.status,
        started_at=resp.started_at,
        submitted_at=resp.submitted_at,
        duration_seconds=resp.duration_seconds,
        gps_latitude=resp.gps_latitude,
        gps_longitude=resp.gps_longitude,
        gps_accuracy_meters=resp.gps_accuracy_meters,
        location_verification_status=getattr(resp, "location_verification_status", None),
        location_verification_details=getattr(resp, "location_verification_details", None),
        is_offline_sync=resp.is_offline_sync,
        quality_score=resp.quality_score,
        risk_level=resp.risk_level,
        answers=[
            ResponseAnswerOut(
                id=a.id,
                question_id=a.question_id,
                answer_text=a.answer_text,
                answer_numeric=a.answer_numeric,
                answer_json=a.answer_json,
            )
            for a in resp.answers
        ],
        attachments=[
            AttachmentOut(
                id=att.id,
                question_id=att.question_id,
                file_name=att.file_name,
                mime_type=att.mime_type,
                file_size_bytes=att.file_size_bytes,
                created_at=att.created_at,
            )
            for att in resp.attachments
        ],
        quality_flags=[
            QualityFlagOut(
                id=f.id,
                rule_code=f.rule_code,
                detector_type=f.detector_type,
                severity=f.severity,
                score_impact=f.score_impact,
                explanation=f.explanation,
                created_at=f.created_at,
            )
            for f in resp.quality_flags
        ],
        reviews=[
            ResponseReviewOut(
                id=rv.id,
                reviewer_id=rv.reviewer_id,
                reviewer_name=rv.reviewer.full_name if rv.reviewer else None,
                decision=rv.decision,
                reason=rv.reason,
                correction_notes=rv.correction_notes,
                created_at=rv.created_at,
            )
            for rv in resp.reviews
        ],
        created_at=resp.created_at,
        updated_at=resp.updated_at,
    )


async def _verify_response_location(
    db: AsyncSession, *, response: SurveyResponse, task: Task | None
) -> None:
    if task is None or task.location_id is None:
        response.location_verification_status = "not_configured"
        response.location_verification_details = {"reason": "No assigned survey area"}
        return
    location = await db.scalar(
        select(SurveyLocation).where(SurveyLocation.id == task.location_id)
    )
    if location is None or not location.is_active:
        response.location_verification_status = "not_configured"
        response.location_verification_details = {"reason": "Assigned survey area is unavailable"}
        return
    if response.gps_latitude is None or response.gps_longitude is None:
        response.location_verification_status = "unavailable"
        response.location_verification_details = {
            "location_id": str(location.id),
            "reason": "Submission did not include GPS coordinates",
        }
        return

    accuracy = response.gps_accuracy_meters
    accuracy_limit = getattr(location, "accuracy_threshold_meters", 100) or 100
    details: dict[str, object] = {
        "location_id": str(location.id),
        "accuracy_meters": accuracy,
        "accuracy_limit_meters": accuracy_limit,
    }
    if accuracy is None:
        response.location_verification_status = "uncertain"
        details["reason"] = "GPS accuracy was not reported"
        response.location_verification_details = details
        return
    if accuracy > accuracy_limit:
        response.location_verification_status = "inaccurate"
        details["reason"] = "Reported GPS accuracy exceeds the survey area's threshold"
        response.location_verification_details = details
        return

    if location.boundary_geojson:
        inside = _point_in_geojson_polygon(
            response.gps_latitude,
            response.gps_longitude,
            location.boundary_geojson,
        )
        if inside is None:
            response.location_verification_status = "uncertain"
            details["reason"] = "The assigned polygon boundary could not be evaluated"
        else:
            response.location_verification_status = "inside_area" if inside else "outside_area"
    else:
        distance_meters = haversine_km(
            location.latitude,
            location.longitude,
            response.gps_latitude,
            response.gps_longitude,
        ) * 1000
        details["distance_meters"] = round(distance_meters, 1)
        if distance_meters - accuracy > location.radius_meters:
            response.location_verification_status = "outside_area"
        elif distance_meters + accuracy <= location.radius_meters:
            response.location_verification_status = "inside_area"
        else:
            response.location_verification_status = "uncertain"
    response.location_verification_details = details


def _response_load_options():
    return (
        selectinload(SurveyResponse.task),
        selectinload(SurveyResponse.worker),
        selectinload(SurveyResponse.answers),
        selectinload(SurveyResponse.attachments),
        selectinload(SurveyResponse.quality_flags),
        selectinload(SurveyResponse.reviews).selectinload(ResponseReview.reviewer),
    )


async def _fetch_response_by_id(
    db: AsyncSession,
    response_id: uuid.UUID,
    *,
    populate_existing: bool = False,
) -> SurveyResponse | None:
    stmt = (
        select(SurveyResponse)
        .options(*_response_load_options())
        .where(SurveyResponse.id == response_id)
    )
    if populate_existing:
        stmt = stmt.execution_options(populate_existing=True)
    return await db.scalar(stmt)


async def _upsert_answers(
    db: AsyncSession, response: SurveyResponse, answers: list[AnswerInput]
) -> None:
    if not answers:
        return

    submitted_q_ids = {item.question_id for item in answers}
    valid_q_ids = set(
        (
            await db.scalars(
                select(Question.id).where(
                    Question.version_id == response.survey_version_id,
                    Question.id.in_(submitted_q_ids),
                )
            )
        ).all()
    )
    invalid_q_ids = submitted_q_ids - valid_q_ids
    if invalid_q_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One or more question IDs are invalid for this survey version",
        )

    existing_rows = list(
        (
            await db.scalars(
                select(ResponseAnswer).where(
                    ResponseAnswer.response_id == response.id,
                    ResponseAnswer.question_id.in_(submitted_q_ids),
                )
            )
        ).all()
    )
    existing_map = {row.question_id: row for row in existing_rows}

    for item in answers:
        row = existing_map.get(item.question_id)
        if row is not None:
            row.answer_text = item.answer_text
            row.answer_numeric = item.answer_numeric
            row.answer_json = item.answer_json
        else:
            row = ResponseAnswer(
                response_id=response.id,
                question_id=item.question_id,
                answer_text=item.answer_text,
                answer_numeric=item.answer_numeric,
                answer_json=item.answer_json,
            )
            db.add(row)
            existing_map[item.question_id] = row


async def _validate_required_answers(
    db: AsyncSession, survey_version_id: uuid.UUID, answers: list[AnswerInput]
) -> None:
    questions = list(
        (await db.scalars(select(Question).where(Question.version_id == survey_version_id))).all()
    )
    provided = {
        a.question_id: a
        for a in answers
        if a.answer_text not in (None, "") or a.answer_numeric is not None or a.answer_json is not None
    }
    missing = [q.text for q in questions if q.is_required and q.id not in provided and not q.conditions]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Required question(s) missing answers: {', '.join(missing[:3])}",
        )


async def save_response_draft(
    db: AsyncSession,
    *,
    payload: ResponseDraftRequest,
    worker: User,
) -> SurveyResponseOut:
    existing_by_key = await db.scalar(
        select(SurveyResponse)
        .options(*_response_load_options())
        .where(SurveyResponse.idempotency_key == payload.idempotency_key)
    )
    if existing_by_key is not None:
        if existing_by_key.worker_id != worker.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Response access denied")
        if existing_by_key.status in {"submitted", "approved", "under_review"}:
            return serialize_response(existing_by_key)
        existing_by_key.gps_latitude = payload.gps_latitude
        existing_by_key.gps_longitude = payload.gps_longitude
        existing_by_key.gps_accuracy_meters = payload.gps_accuracy_meters
        existing_by_key.is_offline_sync = payload.is_offline_sync
        await _upsert_answers(db, existing_by_key, payload.answers)
        await db.commit()
        reloaded = await _fetch_response_by_id(
            db, existing_by_key.id, populate_existing=True
        )
        assert reloaded is not None
        return serialize_response(reloaded)

    task = await db.scalar(select(Task).where(Task.id == payload.task_id))
    if task is None or task.assigned_to_id != worker.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Task is not assigned to your account",
        )

    resp = SurveyResponse(
        idempotency_key=payload.idempotency_key,
        task_id=task.id,
        survey_version_id=task.survey_version_id,
        worker_id=worker.id,
        status="draft",
        started_at=payload.started_at or datetime.now(timezone.utc),
        gps_latitude=payload.gps_latitude,
        gps_longitude=payload.gps_longitude,
        gps_accuracy_meters=payload.gps_accuracy_meters,
        is_offline_sync=payload.is_offline_sync,
    )
    db.add(resp)
    await db.flush()
    await _upsert_answers(db, resp, payload.answers)
    await db.commit()
    reloaded = await _fetch_response_by_id(db, resp.id, populate_existing=True)
    assert reloaded is not None
    return serialize_response(reloaded)


async def submit_response(
    db: AsyncSession,
    *,
    response_id: uuid.UUID,
    payload: ResponseSubmitPayload,
    worker: User,
    ip_address: str | None,
) -> SurveyResponseOut:
    resp = await _fetch_response_by_id(db, response_id)
    if resp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Response not found")
    if resp.worker_id != worker.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Response access denied")
    if resp.status == "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Approved responses cannot be modified",
        )
    if resp.status == "submitted":
        return serialize_response(resp)

    await _upsert_answers(db, resp, payload.answers)
    await db.flush()
    reloaded_resp = await _fetch_response_by_id(db, resp.id, populate_existing=True)
    assert reloaded_resp is not None
    resp = reloaded_resp

    combined_answers = [
        AnswerInput(
            question_id=a.question_id,
            answer_text=a.answer_text,
            answer_numeric=a.answer_numeric,
            answer_json=a.answer_json,
        )
        for a in resp.answers
    ]
    await _validate_required_answers(db, resp.survey_version_id, combined_answers)

    now = datetime.now(timezone.utc)
    resp.status = "submitted"
    resp.submitted_at = payload.submitted_at or now
    if payload.duration_seconds is not None:
        resp.duration_seconds = payload.duration_seconds
    elif resp.started_at:
        resp.duration_seconds = max(0, int((resp.submitted_at - resp.started_at).total_seconds()))

    if payload.gps_latitude is not None:
        resp.gps_latitude = payload.gps_latitude
    if payload.gps_longitude is not None:
        resp.gps_longitude = payload.gps_longitude
    if payload.gps_accuracy_meters is not None:
        resp.gps_accuracy_meters = payload.gps_accuracy_meters
    resp.is_offline_sync = payload.is_offline_sync

    # Transition task to submitted if active
    task = await db.scalar(select(Task).where(Task.id == resp.task_id))
    if task and task.status in {"assigned", "accepted", "in_progress", "rejected"}:
        prev = task.status
        task.status = "submitted"
        db.add(
            TaskHistory(
                task_id=task.id,
                changed_by_id=worker.id,
                from_status=prev,
                to_status="submitted",
                note="Survey response submitted",
            )
        )
        from app.services.tracking_service import stop_active_sessions_for_task

        await stop_active_sessions_for_task(
            db, task_id=task.id, actor_id=worker.id, task_status=task.status
        )
    await _verify_response_location(db, response=resp, task=task)

    await evaluate_response_quality(db, resp)

    await record_audit_log(
        db,
        actor_id=worker.id,
        action="responses.submitted",
        resource_type="survey_response",
        resource_id=str(resp.id),
        metadata={"location_verification_status": resp.location_verification_status},
        ip_address=ip_address,
    )
    if task is not None:
        await notify_task_worker_event(
            db,
            task=task,
            worker=worker,
            event_type="task_submitted",
            event_note="Your survey response has been submitted successfully.",
            event_key=f"response-submitted:{resp.id}",
        )
        await create_notification(
            db,
            user_id=task.assigned_by_id,
            notif_type="response_submitted",
            title="Survey Response Submitted",
            body=f"{worker.full_name} submitted a response for {task.title}.",
            link_url="/admin/responses",
        )
    await db.commit()
    final_resp = await _fetch_response_by_id(db, resp.id, populate_existing=True)
    assert final_resp is not None
    return serialize_response(final_resp)


async def list_responses(
    db: AsyncSession,
    *,
    actor: User,
    status_filter: str | None = None,
    task_id: uuid.UUID | None = None,
) -> list[SurveyResponseOut]:
    stmt = (
        select(SurveyResponse)
        .options(*_response_load_options())
        .order_by(SurveyResponse.created_at.desc())
    )
    if status_filter:
        stmt = stmt.where(SurveyResponse.status == status_filter)
    if task_id:
        stmt = stmt.where(SurveyResponse.task_id == task_id)

    role = actor.role.name if actor.role else ""
    if role == ROLE_FIELD_WORKER:
        stmt = stmt.where(SurveyResponse.worker_id == actor.id)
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

        task_stmt = select(Task.id)
        filters = [Task.assigned_by_id == actor.id]
        if team_ids:
            filters.append(Task.team_id.in_(team_ids))
        if survey_ids:
            filters.append(Task.survey_id.in_(survey_ids))
        task_ids = list((await db.scalars(task_stmt.where(or_(*filters)))).all())
        if not task_ids:
            return []
        stmt = stmt.where(SurveyResponse.task_id.in_(task_ids))

    rows = list((await db.scalars(stmt)).all())
    return [serialize_response(r) for r in rows]


async def get_response_detail(
    db: AsyncSession, *, response_id: uuid.UUID, actor: User
) -> SurveyResponseOut:
    resp = await _fetch_response_by_id(db, response_id)
    if resp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Response not found")
    role = actor.role.name if actor.role else ""
    if role == ROLE_FIELD_WORKER and resp.worker_id != actor.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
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
        task = resp.task or await db.scalar(select(Task).where(Task.id == resp.task_id))
        if task is None or (
            task.team_id not in team_ids
            and task.survey_id not in survey_ids
            and task.assigned_by_id != actor.id
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    return serialize_response(resp)


async def upload_response_attachment(
    db: AsyncSession,
    *,
    response_id: uuid.UUID,
    question_id: uuid.UUID | None,
    file: UploadFile,
    worker: User,
) -> AttachmentOut:
    resp = await db.scalar(select(SurveyResponse).where(SurveyResponse.id == response_id))
    if resp is None or resp.worker_id != worker.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    orig_name = Path(file.filename or "upload.bin").name
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File extension '{ext}' is not allowed",
        )

    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) == 0 or len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File must be between 1 byte and {settings.MAX_UPLOAD_SIZE_MB} MB",
        )

    safe_filename = f"{uuid.uuid4().hex}{ext}"
    dest = settings.upload_path / safe_filename
    dest.write_bytes(content)

    att = Attachment(
        response_id=resp.id,
        question_id=question_id,
        uploaded_by=worker.id,
        file_name=orig_name,
        mime_type=file.content_type or "application/octet-stream",
        file_size_bytes=len(content),
        storage_path=str(dest),
    )
    db.add(att)
    await db.commit()
    await db.refresh(att)
    return AttachmentOut(
        id=att.id,
        question_id=att.question_id,
        file_name=att.file_name,
        mime_type=att.mime_type,
        file_size_bytes=att.file_size_bytes,
        created_at=att.created_at,
    )


async def sync_offline_batch(
    db: AsyncSession,
    *,
    payload: OfflineSyncBatchRequest,
    worker: User,
    ip_address: str | None,
) -> OfflineSyncBatchResponse:
    results: list[OfflineSyncItemResult] = []
    now = datetime.now(timezone.utc)

    for item in payload.items:
        existing = await db.scalar(
            select(SurveyResponse).where(SurveyResponse.idempotency_key == item.idempotency_key)
        )
        if existing is not None:
            results.append(
                OfflineSyncItemResult(
                    idempotency_key=item.idempotency_key,
                    status="already_synced",
                    response_id=existing.id,
                    detail="Idempotent duplicate skipped",
                )
            )
            continue

        task = await db.scalar(select(Task).where(Task.id == item.task_id))
        if task is None or task.assigned_to_id != worker.id:
            results.append(
                OfflineSyncItemResult(
                    idempotency_key=item.idempotency_key,
                    status="conflict",
                    detail="Task is missing or no longer assigned to your account",
                )
            )
            continue

        if task.status == "cancelled":
            results.append(
                OfflineSyncItemResult(
                    idempotency_key=item.idempotency_key,
                    status="conflict",
                    detail="Task was cancelled before synchronization",
                )
            )
            continue

        if task.survey_version_id != item.survey_version_id:
            results.append(
                OfflineSyncItemResult(
                    idempotency_key=item.idempotency_key,
                    status="conflict",
                    detail="Survey version changed since offline cache was downloaded",
                )
            )
            continue

        try:
            await _validate_required_answers(db, item.survey_version_id, item.answers)
        except HTTPException as exc:
            results.append(
                OfflineSyncItemResult(
                    idempotency_key=item.idempotency_key,
                    status="conflict",
                    detail=str(exc.detail),
                )
            )
            continue

        resp = SurveyResponse(
            idempotency_key=item.idempotency_key,
            task_id=task.id,
            survey_version_id=item.survey_version_id,
            worker_id=worker.id,
            status="submitted",
            started_at=item.started_at,
            submitted_at=item.submitted_at or now,
            duration_seconds=item.duration_seconds,
            gps_latitude=item.gps_latitude,
            gps_longitude=item.gps_longitude,
            gps_accuracy_meters=item.gps_accuracy_meters,
            is_offline_sync=True,
        )
        db.add(resp)
        await db.flush()
        await _upsert_answers(db, resp, item.answers)
        await db.flush()
        reloaded = await _fetch_response_by_id(db, resp.id, populate_existing=True)
        assert reloaded is not None
        resp = reloaded
        await evaluate_response_quality(db, resp)
        await _verify_response_location(db, response=resp, task=task)

        if task.status in {"assigned", "accepted", "in_progress", "paused", "rejected"}:
            prev = task.status
            task.status = "submitted"
            db.add(
                TaskHistory(
                    task_id=task.id,
                    changed_by_id=worker.id,
                    from_status=prev,
                    to_status="submitted",
                    note="Offline response synchronized",
                )
            )
            from app.services.tracking_service import stop_active_sessions_for_task

            await stop_active_sessions_for_task(
                db, task_id=task.id, actor_id=worker.id, task_status=task.status
            )

        await record_audit_log(
            db,
            actor_id=worker.id,
            action="responses.offline_synced",
            resource_type="survey_response",
            resource_id=str(resp.id),
            metadata={"location_verification_status": resp.location_verification_status},
            ip_address=ip_address,
        )
        await notify_task_worker_event(
            db,
            task=task,
            worker=worker,
            event_type="task_submitted",
            event_note="Your offline survey response has synchronized successfully.",
            event_key=f"response-submitted:{resp.id}",
        )
        await create_notification(
            db,
            user_id=task.assigned_by_id,
            notif_type="response_submitted",
            title="Survey Response Submitted",
            body=f"{worker.full_name} submitted a response for {task.title}.",
            link_url="/admin/responses",
        )
        results.append(
            OfflineSyncItemResult(
                idempotency_key=item.idempotency_key,
                status="synced",
                response_id=resp.id,
            )
        )

    await db.commit()
    return OfflineSyncBatchResponse(results=results)
