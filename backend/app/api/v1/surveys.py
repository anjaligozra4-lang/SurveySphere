import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import (
    require_admin,
    require_supervisor_or_admin,
    require_survey_draft_access,
)
from app.models.survey import Question, QuestionOption, SurveySection
from app.models.user import User
from app.schemas.auth import MessageResponse
from app.schemas.surveys import (
    AssignSupervisorRequest,
    BulkImportConfirmRequest,
    BulkImportPreviewResponse,
    CategoryCreateRequest,
    CategoryResponse,
    QuestionInput,
    QuestionResponse,
    QuestionTemplateCreate,
    QuestionTemplateResponse,
    ReorderQuestionsRequest,
    SectionInput,
    SectionResponse,
    SurveyCreateRequest,
    SurveyDetailResponse,
    SurveySummary,
    SurveyUpdateRequest,
    SurveyVersionDetail,
)
from app.services import import_service, survey_service
from app.services.audit_service import record_audit_log

router = APIRouter(prefix="/surveys", tags=["Surveys & Studio"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("/categories", response_model=list[CategoryResponse])
async def list_categories(
    _: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[CategoryResponse]:
    return await survey_service.list_categories(db)


@router.post("/categories", response_model=CategoryResponse, status_code=201)
async def create_category(
    payload: CategoryCreateRequest,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> CategoryResponse:
    return await survey_service.create_category(db, payload=payload, actor=actor)


@router.get("/import-template/{fmt}")
async def download_import_template(
    fmt: str,
    _: User = Depends(require_survey_draft_access),
) -> Response:
    if fmt == "csv":
        data = import_service.generate_csv_template()
        return Response(
            content=data,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="surveysphere_import_template.csv"'},
        )
    if fmt == "xlsx":
        data = import_service.generate_xlsx_template()
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="surveysphere_import_template.xlsx"'},
        )
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Format must be csv or xlsx")


@router.get("/question-templates", response_model=list[QuestionTemplateResponse])
async def list_templates(
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> list[QuestionTemplateResponse]:
    return await survey_service.list_question_templates(db, actor=actor)


@router.post("/question-templates", response_model=QuestionTemplateResponse, status_code=201)
async def create_template(
    payload: QuestionTemplateCreate,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> QuestionTemplateResponse:
    return await survey_service.create_question_template(db, payload=payload, actor=actor)


@router.get("", response_model=list[SurveySummary])
async def list_surveys(
    status_filter: str | None = Query(default=None, alias="status"),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[SurveySummary]:
    return await survey_service.list_surveys(db, actor=actor, status_filter=status_filter)


@router.post("", response_model=SurveyDetailResponse, status_code=201)
async def create_survey(
    payload: SurveyCreateRequest,
    request: Request,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.create_survey(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.get("/{survey_id}", response_model=SurveyDetailResponse)
async def get_survey(
    survey_id: uuid.UUID,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.get_survey_detail(db, survey_id=survey_id, actor=actor)


@router.patch("/{survey_id}", response_model=SurveyDetailResponse)
async def update_survey(
    survey_id: uuid.UUID,
    payload: SurveyUpdateRequest,
    request: Request,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.update_survey(
        db, survey_id=survey_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{survey_id}/publish", response_model=SurveyDetailResponse)
async def publish_survey(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.publish_survey(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{survey_id}/unpublish", response_model=SurveyDetailResponse)
async def unpublish_survey(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.unpublish_survey(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{survey_id}/archive", response_model=SurveyDetailResponse)
async def archive_survey(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.archive_survey(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )


@router.delete("/{survey_id}", response_model=MessageResponse)
async def delete_survey(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await survey_service.delete_survey(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )
    return MessageResponse(message="Draft survey deleted")


@router.post("/{survey_id}/duplicate", response_model=SurveyDetailResponse, status_code=201)
async def duplicate_survey(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.duplicate_survey(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/{survey_id}/assign-supervisor", response_model=SurveyDetailResponse)
async def assign_supervisors(
    survey_id: uuid.UUID,
    payload: AssignSupervisorRequest,
    actor: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyDetailResponse:
    return await survey_service.assign_supervisors(
        db, survey_id=survey_id, supervisor_ids=payload.supervisor_ids, actor=actor
    )


@router.post("/{survey_id}/versions/draft", response_model=SurveyVersionDetail)
async def create_draft_version(
    survey_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyVersionDetail:
    return await survey_service.create_draft_version_from_latest(
        db, survey_id=survey_id, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/versions/{version_id}/sections", response_model=SectionResponse, status_code=201)
async def add_section(
    version_id: uuid.UUID,
    payload: SectionInput,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SectionResponse:
    return await survey_service.add_section(db, version_id=version_id, payload=payload, actor=actor)


@router.post("/versions/{version_id}/questions", response_model=QuestionResponse, status_code=201)
async def add_question(
    version_id: uuid.UUID,
    payload: QuestionInput,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> QuestionResponse:
    return await survey_service.add_question(db, version_id=version_id, payload=payload, actor=actor)


@router.patch("/questions/{question_id}", response_model=QuestionResponse)
async def update_question(
    question_id: uuid.UUID,
    payload: QuestionInput,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> QuestionResponse:
    return await survey_service.update_question(
        db, question_id=question_id, payload=payload, actor=actor
    )


@router.delete("/questions/{question_id}", response_model=MessageResponse)
async def delete_question(
    question_id: uuid.UUID,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await survey_service.delete_question(db, question_id=question_id, actor=actor)
    return MessageResponse(message="Question deleted")


@router.post("/questions/{question_id}/duplicate", response_model=QuestionResponse, status_code=201)
async def duplicate_question(
    question_id: uuid.UUID,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> QuestionResponse:
    return await survey_service.duplicate_question(db, question_id=question_id, actor=actor)


@router.post("/versions/{version_id}/questions/reorder", response_model=SurveyVersionDetail)
async def reorder_questions(
    version_id: uuid.UUID,
    payload: ReorderQuestionsRequest,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyVersionDetail:
    return await survey_service.reorder_questions(
        db, version_id=version_id, question_ids=payload.question_ids, actor=actor
    )


@router.post("/versions/{version_id}/import/preview", response_model=BulkImportPreviewResponse)
async def preview_bulk_import(
    version_id: uuid.UUID,
    file: UploadFile = File(...),
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> BulkImportPreviewResponse:
    version = await survey_service._load_version(db, version_id)
    survey_service._authorize_survey_edit(version.survey, actor)
    survey_service._ensure_draft_editable(version)

    content = await file.read()
    existing_texts = {q.text.strip().lower() for q in version.questions}
    return import_service.parse_and_preview_import(
        filename=file.filename or "upload.csv",
        content=content,
        existing_question_texts=existing_texts,
    )


@router.post("/versions/{version_id}/import/confirm", response_model=SurveyVersionDetail)
async def confirm_bulk_import(
    version_id: uuid.UUID,
    payload: BulkImportConfirmRequest,
    request: Request,
    actor: User = Depends(require_survey_draft_access),
    db: AsyncSession = Depends(get_db),
) -> SurveyVersionDetail:
    version = await survey_service._load_version(db, version_id)
    survey_service._authorize_survey_edit(version.survey, actor)
    survey_service._ensure_draft_editable(version)

    section_by_title = {s.title.strip().lower(): s.id for s in version.sections}
    next_order = len(version.questions)

    for item in payload.questions:
        if len(item.text.strip()) < 2:
            continue
        sec_id = None
        if item.section_title and item.section_title.strip():
            key = item.section_title.strip().lower()
            if key not in section_by_title:
                new_sec = SurveySection(
                    version_id=version.id,
                    title=item.section_title.strip(),
                    order_index=len(section_by_title),
                )
                db.add(new_sec)
                await db.flush()
                section_by_title[key] = new_sec.id
            sec_id = section_by_title[key]

        q = Question(
            version_id=version.id,
            section_id=sec_id,
            question_type=item.question_type,
            text=item.text.strip(),
            help_text=item.help_text,
            is_required=item.is_required,
            order_index=next_order,
        )
        db.add(q)
        await db.flush()
        next_order += 1

        for idx, opt_label in enumerate(item.options):
            clean = opt_label.strip()
            if clean:
                db.add(
                    QuestionOption(
                        question_id=q.id,
                        label=clean,
                        value=clean.lower().replace(" ", "_"),
                        order_index=idx,
                    )
                )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.bulk_imported",
        resource_type="survey_version",
        resource_id=str(version.id),
        metadata={"imported_count": len(payload.questions)},
        ip_address=_client_ip(request),
    )
    await db.commit()
    reloaded = await survey_service._load_version(db, version.id)
    return survey_service._serialize_version(reloaded)
