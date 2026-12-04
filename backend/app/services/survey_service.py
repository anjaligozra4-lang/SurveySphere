from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.permissions import ROLE_ADMIN, ROLE_SUPERVISOR
from app.models.survey import (
    Question,
    QuestionCondition,
    QuestionOption,
    QuestionTemplate,
    Survey,
    SurveyAssignment,
    SurveyCategory,
    SurveyLocation,
    SurveySection,
    SurveyVersion,
)
from app.models.task import Task
from app.models.team import Team
from app.models.user import User
from app.schemas.surveys import (
    CategoryCreateRequest,
    CategoryResponse,
    QuestionConditionResponse,
    QuestionInput,
    QuestionOptionResponse,
    QuestionResponse,
    QuestionTemplateCreate,
    QuestionTemplateResponse,
    SectionInput,
    SectionResponse,
    SurveyCreateRequest,
    SurveyDetailResponse,
    SurveyLocationResponse,
    SurveySummary,
    SurveyUpdateRequest,
    SurveyVersionDetail,
)
from app.services.audit_service import record_audit_log


async def _load_survey(db: AsyncSession, survey_id: uuid.UUID) -> Survey:
    stmt = (
        select(Survey)
        .where(Survey.id == survey_id, Survey.deleted_at.is_(None))
        .options(
            selectinload(Survey.versions)
            .selectinload(SurveyVersion.sections),
            selectinload(Survey.versions)
            .selectinload(SurveyVersion.questions)
            .selectinload(Question.options),
            selectinload(Survey.versions)
            .selectinload(SurveyVersion.questions)
            .selectinload(Question.conditions),
            selectinload(Survey.locations),
            selectinload(Survey.assignments).selectinload(SurveyAssignment.supervisor),
        )
    )
    survey = await db.scalar(stmt)
    if survey is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey not found")
    return survey


async def _load_version(db: AsyncSession, version_id: uuid.UUID) -> SurveyVersion:
    stmt = (
        select(SurveyVersion)
        .where(SurveyVersion.id == version_id)
        .options(
            selectinload(SurveyVersion.survey),
            selectinload(SurveyVersion.sections),
            selectinload(SurveyVersion.questions).selectinload(Question.options),
            selectinload(SurveyVersion.questions).selectinload(Question.conditions),
        )
    )
    version = await db.scalar(stmt)
    if version is None or version.survey.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey version not found")
    return version


def _ensure_draft_editable(version: SurveyVersion) -> None:
    if version.is_published:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Published survey versions are immutable. Create a new draft version to make edits.",
        )


def _authorize_survey_edit(survey: Survey, actor: User) -> None:
    role = actor.role.name if actor.role else ""
    if role == ROLE_ADMIN:
        return
    if role == ROLE_SUPERVISOR and actor.can_create_survey_drafts:
        if survey.created_by == actor.id or any(a.supervisor_id == actor.id for a in survey.assignments):
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You are not authorized to modify this survey",
    )


def _serialize_question(q: Question) -> QuestionResponse:
    return QuestionResponse(
        id=q.id,
        version_id=q.version_id,
        section_id=q.section_id,
        question_type=q.question_type,  # type: ignore[arg-type]
        text=q.text,
        help_text=q.help_text,
        is_required=q.is_required,
        validation_rules_json=q.validation_rules_json,
        order_index=q.order_index,
        options=[
            QuestionOptionResponse(
                id=o.id, label=o.label, value=o.value, order_index=o.order_index
            )
            for o in sorted(q.options, key=lambda x: x.order_index)
        ],
        conditions=[
            QuestionConditionResponse(
                id=c.id,
                source_question_id=c.source_question_id,
                operator=c.operator,  # type: ignore[arg-type]
                expected_value_json=c.expected_value_json,
                action=c.action,  # type: ignore[arg-type]
            )
            for c in q.conditions
        ],
    )


def _serialize_version(v: SurveyVersion) -> SurveyVersionDetail:
    return SurveyVersionDetail(
        id=v.id,
        survey_id=v.survey_id,
        version_number=v.version_number,
        is_published=v.is_published,
        published_at=v.published_at,
        created_at=v.created_at,
        sections=[
            SectionResponse(
                id=s.id,
                version_id=s.version_id,
                title=s.title,
                description=s.description,
                order_index=s.order_index,
            )
            for s in sorted(v.sections, key=lambda x: x.order_index)
        ],
        questions=[_serialize_question(q) for q in sorted(v.questions, key=lambda x: x.order_index)],
    )


def _serialize_summary(s: Survey) -> SurveySummary:
    versions = sorted(s.versions, key=lambda v: v.version_number, reverse=True)
    published = next((v for v in versions if v.is_published), None)
    draft = next((v for v in versions if not v.is_published), None)
    parent_survey = getattr(s, "parent_survey", None)
    return SurveySummary(
        id=s.id,
        title=s.title,
        description=s.description,
        category_id=s.category_id,
        category_name=s.category.name if s.category else None,
        parent_survey_id=getattr(s, "parent_survey_id", None),
        parent_survey_title=parent_survey.title if parent_survey else None,
        target_audience=s.target_audience,
        objective=s.objective,
        instructions=s.instructions,
        status=s.status,
        start_date=s.start_date,
        end_date=s.end_date,
        response_target=s.response_target,
        latest_version_number=versions[0].version_number if versions else 1,
        published_version_id=published.id if published else None,
        draft_version_id=draft.id if draft else None,
        assigned_supervisors=[
            {"id": str(a.supervisor_id), "full_name": a.supervisor.full_name}
            for a in s.assignments
            if a.supervisor
        ],
        locations=[
            SurveyLocationResponse(
                id=loc.id,
                name=loc.name,
                area_name=loc.area_name,
                state=loc.state,
                district=loc.district,
                constituency=loc.constituency,
                village=loc.village,
                ward=loc.ward,
                address=loc.address,
                latitude=loc.latitude,
                longitude=loc.longitude,
                radius_meters=loc.radius_meters,
                assigned_team_id=loc.assigned_team_id,
                assigned_worker_id=loc.assigned_worker_id,
                is_active=loc.is_active,
            )
            for loc in s.locations
        ],
        created_at=s.created_at,
        updated_at=s.updated_at,
    )


async def list_categories(db: AsyncSession) -> list[CategoryResponse]:
    rows = list(
        (
            await db.scalars(
                select(SurveyCategory)
                .where(SurveyCategory.is_active.is_(True))
                .order_by(SurveyCategory.name.asc())
            )
        ).all()
    )
    return [
        CategoryResponse(id=r.id, name=r.name, description=r.description, is_active=r.is_active)
        for r in rows
    ]


async def create_category(
    db: AsyncSession, *, payload: CategoryCreateRequest, actor: User
) -> CategoryResponse:
    existing = await db.scalar(select(SurveyCategory).where(SurveyCategory.name == payload.name.strip()))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Category already exists")
    cat = SurveyCategory(name=payload.name.strip(), description=payload.description)
    db.add(cat)
    await db.flush()
    await record_audit_log(
        db, actor_id=actor.id, action="surveys.category_created", resource_type="survey_category", resource_id=str(cat.id)
    )
    await db.commit()
    return CategoryResponse(id=cat.id, name=cat.name, description=cat.description, is_active=cat.is_active)


async def get_supervisor_task_survey_ids(
    db: AsyncSession, supervisor_id: uuid.UUID
) -> set[uuid.UUID]:
    """Return survey IDs linked via tasks for teams this supervisor leads or assigned directly."""
    team_ids = list(
        (await db.scalars(select(Team.id).where(Team.supervisor_id == supervisor_id))).all()
    )
    filters = [Task.assigned_by_id == supervisor_id]
    if team_ids:
        filters.append(Task.team_id.in_(team_ids))
    return set((await db.scalars(select(Task.survey_id).where(or_(*filters)))).all())


async def list_surveys(db: AsyncSession, *, actor: User, status_filter: str | None = None) -> list[SurveySummary]:
    stmt = (
        select(Survey)
        .where(Survey.deleted_at.is_(None))
        .options(
            selectinload(Survey.versions),
            selectinload(Survey.locations),
            selectinload(Survey.assignments).selectinload(SurveyAssignment.supervisor),
        )
        .order_by(Survey.updated_at.desc())
    )
    if status_filter:
        stmt = stmt.where(Survey.status == status_filter)
    surveys = list((await db.scalars(stmt)).all())

    role = actor.role.name if actor.role else ""
    if role == ROLE_SUPERVISOR:
        task_survey_ids = await get_supervisor_task_survey_ids(db, actor.id)
        surveys = [
            s
            for s in surveys
            if s.created_by == actor.id
            or s.id in task_survey_ids
            or any(a.supervisor_id == actor.id for a in s.assignments)
        ]
    return [_serialize_summary(s) for s in surveys]


async def get_survey_detail(db: AsyncSession, *, survey_id: uuid.UUID, actor: User) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    role = actor.role.name if actor.role else ""
    if role == ROLE_SUPERVISOR:
        has_direct_access = survey.created_by == actor.id or any(
            a.supervisor_id == actor.id for a in survey.assignments
        )
        if not has_direct_access:
            task_survey_ids = await get_supervisor_task_survey_ids(db, actor.id)
            if survey.id not in task_survey_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Survey access denied")

    summary = _serialize_summary(survey)
    versions = [_serialize_version(v) for v in sorted(survey.versions, key=lambda x: x.version_number, reverse=True)]
    return SurveyDetailResponse(**summary.model_dump(), versions=versions)


async def create_survey(
    db: AsyncSession, *, payload: SurveyCreateRequest, actor: User, ip_address: str | None
) -> SurveyDetailResponse:
    if payload.parent_survey_id is not None:
        parent = await db.scalar(
            select(Survey.id).where(Survey.id == payload.parent_survey_id, Survey.deleted_at.is_(None))
        )
        if parent is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Original main survey/campaign not found",
            )

    survey = Survey(
        title=payload.title.strip(),
        description=payload.description,
        category_id=payload.category_id,
        parent_survey_id=payload.parent_survey_id,
        target_audience=payload.target_audience,
        objective=payload.objective,
        instructions=payload.instructions,
        status="draft",
        start_date=payload.start_date,
        end_date=payload.end_date,
        response_target=payload.response_target,
        created_by=actor.id,
    )
    db.add(survey)
    await db.flush()

    version = SurveyVersion(
        survey_id=survey.id,
        version_number=1,
        is_published=False,
        created_by=actor.id,
    )
    db.add(version)
    await db.flush()

    db.add(SurveySection(version_id=version.id, title="General", order_index=0))

    for loc in payload.locations:
        db.add(
            SurveyLocation(
                survey_id=survey.id,
                name=loc.name,
                area_name=loc.area_name,
                state=loc.state,
                district=loc.district,
                constituency=loc.constituency,
                village=loc.village,
                ward=loc.ward,
                address=loc.address,
                latitude=loc.latitude,
                longitude=loc.longitude,
                radius_meters=loc.radius_meters,
                assigned_team_id=loc.assigned_team_id,
                assigned_worker_id=loc.assigned_worker_id,
            )
        )

    if actor.role and actor.role.name == ROLE_ADMIN:
        for sup_id in set(payload.assigned_supervisor_ids):
            db.add(
                SurveyAssignment(
                    survey_id=survey.id, supervisor_id=sup_id, assigned_by=actor.id
                )
            )
    elif actor.role and actor.role.name == ROLE_SUPERVISOR:
        db.add(SurveyAssignment(survey_id=survey.id, supervisor_id=actor.id, assigned_by=actor.id))

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.created",
        resource_type="survey",
        resource_id=str(survey.id),
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def update_survey(
    db: AsyncSession,
    *,
    survey_id: uuid.UUID,
    payload: SurveyUpdateRequest,
    actor: User,
    ip_address: str | None,
) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    _authorize_survey_edit(survey, actor)
    if survey.status == "archived":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Archived surveys cannot be edited")

    if payload.parent_survey_id is not None:
        if payload.parent_survey_id == survey.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A survey cannot be its own parent campaign",
            )
        parent = await db.scalar(
            select(Survey.id).where(Survey.id == payload.parent_survey_id, Survey.deleted_at.is_(None))
        )
        if parent is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Original main survey/campaign not found",
            )
        survey.parent_survey_id = payload.parent_survey_id

    for field in (
        "title",
        "description",
        "category_id",
        "target_audience",
        "objective",
        "instructions",
        "start_date",
        "end_date",
        "response_target",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(survey, field, val.strip() if isinstance(val, str) else val)

    if payload.locations is not None:
        survey.locations.clear()
        await db.flush()
        for loc in payload.locations:
            db.add(
                SurveyLocation(
                    survey_id=survey.id,
                    name=loc.name,
                    area_name=loc.area_name,
                    state=loc.state,
                    district=loc.district,
                    constituency=loc.constituency,
                    village=loc.village,
                    ward=loc.ward,
                    address=loc.address,
                    latitude=loc.latitude,
                    longitude=loc.longitude,
                    radius_meters=loc.radius_meters,
                    assigned_team_id=loc.assigned_team_id,
                    assigned_worker_id=loc.assigned_worker_id,
                )
            )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.updated",
        resource_type="survey",
        resource_id=str(survey.id),
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def publish_survey(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    draft = next((v for v in survey.versions if not v.is_published), None)
    if draft is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No unpublished draft version to publish")
    if len(draft.questions) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot publish a survey with zero questions",
        )

    now = datetime.now(timezone.utc)
    draft.is_published = True
    draft.published_at = now
    survey.status = "published"

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.published",
        resource_type="survey",
        resource_id=str(survey.id),
        metadata={"version_number": draft.version_number},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def unpublish_survey(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    survey.status = "draft"
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.unpublished",
        resource_type="survey",
        resource_id=str(survey.id),
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def archive_survey(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    survey.status = "archived"
    survey.archived_at = datetime.now(timezone.utc)
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.archived",
        resource_type="survey",
        resource_id=str(survey.id),
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def delete_survey(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> None:
    survey = await _load_survey(db, survey_id)
    if any(v.is_published for v in survey.versions):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Published surveys cannot be permanently deleted; archive them instead to preserve historical data",
        )
    survey.deleted_at = datetime.now(timezone.utc)
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.deleted",
        resource_type="survey",
        resource_id=str(survey.id),
        ip_address=ip_address,
    )
    await db.commit()


async def create_draft_version_from_latest(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> SurveyVersionDetail:
    survey = await _load_survey(db, survey_id)
    _authorize_survey_edit(survey, actor)
    existing_draft = next((v for v in survey.versions if not v.is_published), None)
    if existing_draft is not None:
        return _serialize_version(existing_draft)

    latest = max(survey.versions, key=lambda v: v.version_number)
    new_version = SurveyVersion(
        survey_id=survey.id,
        version_number=latest.version_number + 1,
        is_published=False,
        created_by=actor.id,
    )
    db.add(new_version)
    await db.flush()

    section_map: dict[uuid.UUID, uuid.UUID] = {}
    for sec in sorted(latest.sections, key=lambda x: x.order_index):
        cloned_sec = SurveySection(
            version_id=new_version.id,
            title=sec.title,
            description=sec.description,
            order_index=sec.order_index,
        )
        db.add(cloned_sec)
        await db.flush()
        section_map[sec.id] = cloned_sec.id

    question_map: dict[uuid.UUID, uuid.UUID] = {}
    for q in sorted(latest.questions, key=lambda x: x.order_index):
        cloned_q = Question(
            version_id=new_version.id,
            section_id=section_map.get(q.section_id) if q.section_id else None,
            question_type=q.question_type,
            text=q.text,
            help_text=q.help_text,
            is_required=q.is_required,
            validation_rules_json=q.validation_rules_json,
            order_index=q.order_index,
        )
        db.add(cloned_q)
        await db.flush()
        question_map[q.id] = cloned_q.id

        for opt in q.options:
            db.add(
                QuestionOption(
                    question_id=cloned_q.id,
                    label=opt.label,
                    value=opt.value,
                    order_index=opt.order_index,
                )
            )

    for q in latest.questions:
        for cond in q.conditions:
            if cond.source_question_id in question_map and cond.target_question_id in question_map:
                db.add(
                    QuestionCondition(
                        target_question_id=question_map[cond.target_question_id],
                        source_question_id=question_map[cond.source_question_id],
                        operator=cond.operator,
                        expected_value_json=cond.expected_value_json,
                        action=cond.action,
                    )
                )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.draft_version_created",
        resource_type="survey_version",
        resource_id=str(new_version.id),
        metadata={"survey_id": str(survey.id), "version_number": new_version.version_number},
        ip_address=ip_address,
    )
    await db.commit()
    reloaded = await _load_version(db, new_version.id)
    return _serialize_version(reloaded)


async def duplicate_survey(
    db: AsyncSession, *, survey_id: uuid.UUID, actor: User, ip_address: str | None
) -> SurveyDetailResponse:
    source = await _load_survey(db, survey_id)
    _authorize_survey_edit(source, actor)

    clone = Survey(
        title=f"{source.title} (Copy)",
        description=source.description,
        category_id=source.category_id,
        target_audience=source.target_audience,
        objective=source.objective,
        instructions=source.instructions,
        status="draft",
        start_date=source.start_date,
        end_date=source.end_date,
        response_target=source.response_target,
        created_by=actor.id,
    )
    db.add(clone)
    await db.flush()

    for loc in source.locations:
        db.add(
            SurveyLocation(
                survey_id=clone.id,
                name=loc.name,
                address=loc.address,
                latitude=loc.latitude,
                longitude=loc.longitude,
                radius_meters=loc.radius_meters,
            )
        )

    latest = max(source.versions, key=lambda v: v.version_number)
    new_v = SurveyVersion(survey_id=clone.id, version_number=1, is_published=False, created_by=actor.id)
    db.add(new_v)
    await db.flush()

    sec_map: dict[uuid.UUID, uuid.UUID] = {}
    for sec in latest.sections:
        ns = SurveySection(
            version_id=new_v.id, title=sec.title, description=sec.description, order_index=sec.order_index
        )
        db.add(ns)
        await db.flush()
        sec_map[sec.id] = ns.id

    q_map: dict[uuid.UUID, uuid.UUID] = {}
    for q in sorted(latest.questions, key=lambda x: x.order_index):
        nq = Question(
            version_id=new_v.id,
            section_id=sec_map.get(q.section_id) if q.section_id else None,
            question_type=q.question_type,
            text=q.text,
            help_text=q.help_text,
            is_required=q.is_required,
            validation_rules_json=q.validation_rules_json,
            order_index=q.order_index,
        )
        db.add(nq)
        await db.flush()
        q_map[q.id] = nq.id
        for opt in q.options:
            db.add(QuestionOption(question_id=nq.id, label=opt.label, value=opt.value, order_index=opt.order_index))

    for q in latest.questions:
        for cond in q.conditions:
            if cond.source_question_id in q_map and cond.target_question_id in q_map:
                db.add(
                    QuestionCondition(
                        target_question_id=q_map[cond.target_question_id],
                        source_question_id=q_map[cond.source_question_id],
                        operator=cond.operator,
                        expected_value_json=cond.expected_value_json,
                        action=cond.action,
                    )
                )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="surveys.duplicated",
        resource_type="survey",
        resource_id=str(clone.id),
        metadata={"source_survey_id": str(source.id)},
        ip_address=ip_address,
    )
    await db.commit()
    return await get_survey_detail(db, survey_id=clone.id, actor=actor)


async def assign_supervisors(
    db: AsyncSession, *, survey_id: uuid.UUID, supervisor_ids: list[uuid.UUID], actor: User
) -> SurveyDetailResponse:
    survey = await _load_survey(db, survey_id)
    survey.assignments.clear()
    await db.flush()
    for sup_id in set(supervisor_ids):
        sup = await db.scalar(select(User).where(User.id == sup_id, User.deleted_at.is_(None)))
        if sup is None or sup.role is None or sup.role.name != ROLE_SUPERVISOR:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid supervisor ID")
        db.add(SurveyAssignment(survey_id=survey.id, supervisor_id=sup_id, assigned_by=actor.id))
    await db.commit()
    return await get_survey_detail(db, survey_id=survey.id, actor=actor)


async def add_section(
    db: AsyncSession, *, version_id: uuid.UUID, payload: SectionInput, actor: User
) -> SectionResponse:
    version = await _load_version(db, version_id)
    _authorize_survey_edit(version.survey, actor)
    _ensure_draft_editable(version)
    sec = SurveySection(
        version_id=version.id,
        title=payload.title.strip(),
        description=payload.description,
        order_index=payload.order_index,
    )
    db.add(sec)
    await db.commit()
    await db.refresh(sec)
    return SectionResponse(
        id=sec.id, version_id=sec.version_id, title=sec.title, description=sec.description, order_index=sec.order_index
    )


async def add_question(
    db: AsyncSession, *, version_id: uuid.UUID, payload: QuestionInput, actor: User
) -> QuestionResponse:
    version = await _load_version(db, version_id)
    _authorize_survey_edit(version.survey, actor)
    _ensure_draft_editable(version)

    next_index = payload.order_index if payload.order_index > 0 else len(version.questions)
    q = Question(
        version_id=version.id,
        section_id=payload.section_id,
        question_type=payload.question_type,
        text=payload.text.strip(),
        help_text=payload.help_text,
        is_required=payload.is_required,
        validation_rules_json=payload.validation_rules_json,
        order_index=next_index,
    )
    db.add(q)
    await db.flush()

    for idx, opt in enumerate(payload.options):
        db.add(
            QuestionOption(
                question_id=q.id,
                label=opt.label.strip(),
                value=opt.value.strip(),
                order_index=opt.order_index if opt.order_index else idx,
            )
        )
    for cond in payload.conditions:
        db.add(
            QuestionCondition(
                target_question_id=q.id,
                source_question_id=cond.source_question_id,
                operator=cond.operator,
                expected_value_json=cond.expected_value_json,
                action=cond.action,
            )
        )
    await db.commit()
    reloaded = await db.scalar(
        select(Question)
        .where(Question.id == q.id)
        .options(selectinload(Question.options), selectinload(Question.conditions))
    )
    assert reloaded is not None
    return _serialize_question(reloaded)


async def update_question(
    db: AsyncSession, *, question_id: uuid.UUID, payload: QuestionInput, actor: User
) -> QuestionResponse:
    q = await db.scalar(
        select(Question)
        .where(Question.id == question_id)
        .options(
            selectinload(Question.version).selectinload(SurveyVersion.survey),
            selectinload(Question.options),
            selectinload(Question.conditions),
        )
    )
    if q is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    _authorize_survey_edit(q.version.survey, actor)
    _ensure_draft_editable(q.version)

    q.section_id = payload.section_id
    q.question_type = payload.question_type
    q.text = payload.text.strip()
    q.help_text = payload.help_text
    q.is_required = payload.is_required
    q.validation_rules_json = payload.validation_rules_json
    q.order_index = payload.order_index

    q.options.clear()
    q.conditions.clear()
    await db.flush()

    for idx, opt in enumerate(payload.options):
        db.add(
            QuestionOption(
                question_id=q.id,
                label=opt.label.strip(),
                value=opt.value.strip(),
                order_index=opt.order_index if opt.order_index else idx,
            )
        )
    for cond in payload.conditions:
        db.add(
            QuestionCondition(
                target_question_id=q.id,
                source_question_id=cond.source_question_id,
                operator=cond.operator,
                expected_value_json=cond.expected_value_json,
                action=cond.action,
            )
        )
    await db.commit()
    reloaded = await db.scalar(
        select(Question)
        .where(Question.id == q.id)
        .options(selectinload(Question.options), selectinload(Question.conditions))
    )
    assert reloaded is not None
    return _serialize_question(reloaded)


async def delete_question(db: AsyncSession, *, question_id: uuid.UUID, actor: User) -> None:
    q = await db.scalar(
        select(Question)
        .where(Question.id == question_id)
        .options(selectinload(Question.version).selectinload(SurveyVersion.survey))
    )
    if q is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    _authorize_survey_edit(q.version.survey, actor)
    _ensure_draft_editable(q.version)
    await db.delete(q)
    await db.commit()


async def duplicate_question(
    db: AsyncSession, *, question_id: uuid.UUID, actor: User
) -> QuestionResponse:
    q = await db.scalar(
        select(Question)
        .where(Question.id == question_id)
        .options(
            selectinload(Question.version).selectinload(SurveyVersion.survey),
            selectinload(Question.options),
            selectinload(Question.conditions),
        )
    )
    if q is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    _authorize_survey_edit(q.version.survey, actor)
    _ensure_draft_editable(q.version)

    clone = Question(
        version_id=q.version_id,
        section_id=q.section_id,
        question_type=q.question_type,
        text=f"{q.text} (Copy)",
        help_text=q.help_text,
        is_required=q.is_required,
        validation_rules_json=q.validation_rules_json,
        order_index=q.order_index + 1,
    )
    db.add(clone)
    await db.flush()
    for opt in q.options:
        db.add(
            QuestionOption(
                question_id=clone.id, label=opt.label, value=opt.value, order_index=opt.order_index
            )
        )
    await db.commit()
    reloaded = await db.scalar(
        select(Question)
        .where(Question.id == clone.id)
        .options(selectinload(Question.options), selectinload(Question.conditions))
    )
    assert reloaded is not None
    return _serialize_question(reloaded)


async def reorder_questions(
    db: AsyncSession, *, version_id: uuid.UUID, question_ids: list[uuid.UUID], actor: User
) -> SurveyVersionDetail:
    version = await _load_version(db, version_id)
    _authorize_survey_edit(version.survey, actor)
    _ensure_draft_editable(version)

    order_lookup = {qid: idx for idx, qid in enumerate(question_ids)}
    for q in version.questions:
        if q.id in order_lookup:
            q.order_index = order_lookup[q.id]
    await db.commit()
    reloaded = await _load_version(db, version_id)
    return _serialize_version(reloaded)


async def list_question_templates(db: AsyncSession, *, actor: User) -> list[QuestionTemplateResponse]:
    rows = list(
        (
            await db.scalars(
                select(QuestionTemplate)
                .where(
                    (QuestionTemplate.is_shared.is_(True)) | (QuestionTemplate.created_by == actor.id)
                )
                .order_by(QuestionTemplate.created_at.desc())
            )
        ).all()
    )
    return [
        QuestionTemplateResponse(
            id=r.id,
            title=r.title,
            category=r.category,
            question_type=r.question_type,  # type: ignore[arg-type]
            template_json=r.template_json,
            is_shared=r.is_shared,
            created_at=r.created_at,
        )
        for r in rows
    ]


async def create_question_template(
    db: AsyncSession, *, payload: QuestionTemplateCreate, actor: User
) -> QuestionTemplateResponse:
    tpl = QuestionTemplate(
        title=payload.title.strip(),
        category=payload.category,
        question_type=payload.question_type,
        template_json=payload.template_json,
        created_by=actor.id,
        is_shared=payload.is_shared,
    )
    db.add(tpl)
    await db.commit()
    await db.refresh(tpl)
    return QuestionTemplateResponse(
        id=tpl.id,
        title=tpl.title,
        category=tpl.category,
        question_type=tpl.question_type,  # type: ignore[arg-type]
        template_json=tpl.template_json,
        is_shared=tpl.is_shared,
        created_at=tpl.created_at,
    )
