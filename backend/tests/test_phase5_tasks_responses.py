from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
import uuid

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
from app.models.audit import SystemSetting
from app.models.notification import Notification
from app.models.response import ResponseAnswer, SurveyResponse
from app.models.task import Task, TaskHistory
from app.schemas.responses import AnswerInput, ResponseDraftRequest
from app.schemas.tasks import TaskAssignRequest
from app.services import response_service, task_service
from app.services.task_service import haversine_km, validate_task_transition


def test_task_status_transitions_enforced_by_state_and_role() -> None:
    validate_task_transition("assigned", "accepted", ROLE_FIELD_WORKER)
    validate_task_transition("accepted", "in_progress", ROLE_FIELD_WORKER)
    validate_task_transition("in_progress", "submitted", ROLE_FIELD_WORKER)
    validate_task_transition("submitted", "completed", ROLE_SUPERVISOR)
    validate_task_transition("submitted", "rejected", ROLE_ADMIN)

    # Illegal jump
    with pytest.raises(HTTPException) as exc1:
        validate_task_transition("pending", "completed", ROLE_ADMIN)
    assert exc1.value.status_code == 400

    # Worker cannot mark own task completed directly
    with pytest.raises(HTTPException) as exc2:
        validate_task_transition("submitted", "completed", ROLE_FIELD_WORKER)
    assert exc2.value.status_code == 403


def test_haversine_distance_calculation() -> None:
    # Approx distance between New Delhi and Chandigarh (~240-250 km)
    dist = haversine_km(28.6139, 77.2090, 30.7333, 76.7794)
    assert 220.0 < dist < 260.0


def test_worker_cannot_create_or_assign_tasks() -> None:
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: worker
    client = TestClient(app)
    try:
        assert (
            client.post(
                "/api/v1/tasks",
                json={"survey_id": str(uuid.uuid4()), "title": "Unauthorized Task"},
            ).status_code
            == 403
        )
        assert client.get("/api/v1/tasks/recommendations").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_non_worker_blocked_from_saving_response_draft() -> None:
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(app)
    try:
        res = client.post(
            "/api/v1/responses/draft",
            json={"task_id": str(uuid.uuid4()), "answers": []},
        )
        assert res.status_code == 403
    finally:
        app.dependency_overrides.clear()


async def test_upsert_answers_never_triggers_unloaded_relationship_and_dedupes() -> None:
    version_id = uuid.uuid4()
    resp_id = uuid.uuid4()
    q1 = uuid.uuid4()
    q2 = uuid.uuid4()

    # ORM SurveyResponse attached to nothing (answers would raise DetachedInstanceError if touched)
    resp = SurveyResponse(
        id=resp_id,
        idempotency_key=uuid.uuid4(),
        task_id=uuid.uuid4(),
        survey_version_id=version_id,
        worker_id=uuid.uuid4(),
        status="draft",
    )

    existing_q1 = ResponseAnswer(
        id=uuid.uuid4(),
        response_id=resp_id,
        question_id=q1,
        answer_text="24",
        answer_numeric=24,
        answer_json=None,
    )

    db = AsyncMock()
    db.add = lambda obj: added.append(obj)
    added: list[ResponseAnswer] = []
    db.scalars = AsyncMock(
        side_effect=[
            SimpleNamespace(all=lambda: [q1, q2]),
            SimpleNamespace(all=lambda: [existing_q1]),
        ]
    )

    await response_service._upsert_answers(
        db,
        resp,
        [
            AnswerInput(question_id=q1, answer_text="28", answer_numeric=28),
            AnswerInput(question_id=q2, answer_text="water_supply"),
            # Duplicate question_id in same payload updates newly added row instead of inserting twice
            AnswerInput(question_id=q2, answer_text="roads_infrastructure"),
        ],
    )

    assert existing_q1.answer_text == "28"
    assert existing_q1.answer_numeric == 28
    assert len(added) == 1
    assert added[0].question_id == q2
    assert added[0].answer_text == "roads_infrastructure"


async def test_upsert_answers_rejects_invalid_question_id() -> None:
    resp = SurveyResponse(
        id=uuid.uuid4(),
        idempotency_key=uuid.uuid4(),
        task_id=uuid.uuid4(),
        survey_version_id=uuid.uuid4(),
        worker_id=uuid.uuid4(),
        status="draft",
    )
    bad_q = uuid.uuid4()
    db = AsyncMock()
    db.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: []))

    with pytest.raises(HTTPException) as exc:
        await response_service._upsert_answers(
            db, resp, [AnswerInput(question_id=bad_q, answer_text="bad")]
        )
    assert exc.value.status_code == 400


async def test_save_response_draft_first_update_and_reload_flow(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(timezone.utc)
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Punjab Field Worker 01",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    other_worker = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Other Worker",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    task_id = uuid.uuid4()
    version_id = uuid.uuid4()
    idem_key = uuid.uuid4()
    q1_id = uuid.uuid4()
    q2_id = uuid.uuid4()

    task = SimpleNamespace(
        id=task_id,
        title="Punjab Public Opinion Survey - Field Collection",
        assigned_to_id=worker.id,
        survey_version_id=version_id,
    )

    stored_answers: dict[uuid.UUID, ResponseAnswer] = {}
    stored_response: list[SurveyResponse] = []

    class FakeSession:
        def __init__(self) -> None:
            self._pending: list[object] = []

        def add(self, obj: object) -> None:
            if isinstance(obj, SurveyResponse) and getattr(obj, "id", None) is None:
                obj.id = uuid.uuid4()
                obj.created_at = now
                obj.updated_at = now
            if isinstance(obj, ResponseAnswer) and getattr(obj, "id", None) is None:
                obj.id = uuid.uuid4()
            self._pending.append(obj)

        async def flush(self) -> None:
            for obj in self._pending:
                if isinstance(obj, SurveyResponse) and obj not in stored_response:
                    stored_response.append(obj)
                elif isinstance(obj, ResponseAnswer):
                    stored_answers[obj.question_id] = obj
            self._pending.clear()

        async def commit(self) -> None:
            await self.flush()

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                return task
            if "FROM survey_responses" in sql:
                if not stored_response:
                    return None
                r = stored_response[0]
                return SimpleNamespace(
                    id=r.id,
                    idempotency_key=r.idempotency_key,
                    task_id=r.task_id,
                    task=task,
                    survey_version_id=r.survey_version_id,
                    worker_id=r.worker_id,
                    worker=worker,
                    status=r.status,
                    started_at=r.started_at,
                    submitted_at=r.submitted_at,
                    duration_seconds=r.duration_seconds,
                    gps_latitude=r.gps_latitude,
                    gps_longitude=r.gps_longitude,
                    gps_accuracy_meters=r.gps_accuracy_meters,
                    is_offline_sync=r.is_offline_sync,
                    quality_score=r.quality_score,
                    risk_level=r.risk_level,
                    answers=list(stored_answers.values()),
                    attachments=[],
                    quality_flags=[],
                    reviews=[],
                    created_at=r.created_at,
                    updated_at=r.updated_at,
                )
            return None

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM questions" in sql:
                return SimpleNamespace(all=lambda: [q1_id, q2_id])
            if "FROM response_answers" in sql:
                return SimpleNamespace(all=lambda: list(stored_answers.values()))
            return SimpleNamespace(all=lambda: [])

    db = FakeSession()

    # 1. First draft save with Q1 (age) + Q2 (multiple choice)
    first = await response_service.save_response_draft(
        db,  # type: ignore[arg-type]
        payload=ResponseDraftRequest(
            idempotency_key=idem_key,
            task_id=task_id,
            answers=[
                AnswerInput(question_id=q1_id, answer_text="31", answer_numeric=31),
                AnswerInput(question_id=q2_id, answer_text="employment"),
            ],
        ),
        worker=worker,  # type: ignore[arg-type]
    )
    assert first.status == "draft"
    assert len(first.answers) == 2
    by_q = {a.question_id: a for a in first.answers}
    assert by_q[q1_id].answer_numeric == 31
    assert by_q[q2_id].answer_text == "employment"

    # 2. Subsequent update to same draft updates both Q1 and Q2 without duplicates
    second = await response_service.save_response_draft(
        db,  # type: ignore[arg-type]
        payload=ResponseDraftRequest(
            idempotency_key=idem_key,
            task_id=task_id,
            answers=[
                AnswerInput(question_id=q1_id, answer_text="32", answer_numeric=32),
                AnswerInput(question_id=q2_id, answer_text="education"),
            ],
        ),
        worker=worker,  # type: ignore[arg-type]
    )
    assert second.id == first.id
    assert len(second.answers) == 2
    by_q2 = {a.question_id: a for a in second.answers}
    assert by_q2[q1_id].answer_numeric == 32
    assert by_q2[q2_id].answer_text == "education"

    # 3. Reloading draft returns saved answers
    reloaded = await response_service.get_response_detail(
        db, response_id=first.id, actor=worker  # type: ignore[arg-type]
    )
    assert len(reloaded.answers) == 2
    assert {a.question_id: a.answer_text for a in reloaded.answers} == {
        q1_id: "32",
        q2_id: "education",
    }

    # 4. Ownership enforced: another worker cannot update or view the draft
    with pytest.raises(HTTPException) as exc_other_save:
        await response_service.save_response_draft(
            db,  # type: ignore[arg-type]
            payload=ResponseDraftRequest(idempotency_key=idem_key, task_id=task_id, answers=[]),
            worker=other_worker,  # type: ignore[arg-type]
        )
    assert exc_other_save.value.status_code == 403

    with pytest.raises(HTTPException) as exc_other_get:
        await response_service.get_response_detail(
            db, response_id=first.id, actor=other_worker  # type: ignore[arg-type]
        )
    assert exc_other_get.value.status_code == 403

    # 5. Unassigned task rejected
    unassigned_idem = uuid.uuid4()
    stored_response_backup = list(stored_response)
    stored_response.clear()
    with pytest.raises(HTTPException) as exc_task:
        await response_service.save_response_draft(
            db,  # type: ignore[arg-type]
            payload=ResponseDraftRequest(
                idempotency_key=unassigned_idem, task_id=task_id, answers=[]
            ),
            worker=other_worker,  # type: ignore[arg-type]
        )
    assert exc_task.value.status_code == 403
    stored_response.extend(stored_response_backup)


async def test_admin_assigns_pending_task_in_place_and_worker_sees_it() -> None:
    admin_id = uuid.uuid4()
    worker_id = uuid.uuid4()
    survey_id = uuid.uuid4()
    version_id = uuid.uuid4()
    team_id = uuid.uuid4()
    task_id = uuid.uuid4()
    deadline = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)

    admin = SimpleNamespace(
        id=admin_id,
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    worker = SimpleNamespace(
        id=worker_id,
        full_name="Punjab Field Worker 01",
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )

    task = SimpleNamespace(
        id=task_id,
        survey_id=survey_id,
        survey=SimpleNamespace(title="Punjab Public Opinion Survey"),
        survey_version_id=version_id,
        team_id=team_id,
        team=SimpleNamespace(name="Punjab Regional Team"),
        assigned_to_id=None,
        assigned_to=None,
        assigned_by_id=admin_id,
        location_id=None,
        location=None,
        title="Punjab Public Opinion Survey - GPS Tracking Test",
        instructions=None,
        priority="high",
        status="pending",
        deadline=deadline,
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )
    added_objects: list[object] = []

    class FakeAssignDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                return task
            if "FROM users" in sql:
                return worker
            if "FROM notification_preferences" in sql:
                return None
            return None

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                if "SELECT tasks.assigned_to_id" in sql:
                    return SimpleNamespace(
                        all=lambda: [worker_id] if task.assigned_to_id == worker_id else []
                    )
                items = [task] if task.assigned_to_id == worker_id else []
                return SimpleNamespace(all=lambda: items)
            return SimpleNamespace(all=lambda: [])

        def add(self, obj):
            added_objects.append(obj)
            if isinstance(obj, TaskHistory):
                obj.id = uuid.uuid4()
                obj.created_at = now
                task.history.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def execute(self, _stmt):
            return None

    db = FakeAssignDB()

    # Before assignment: worker does NOT see the pending unassigned task
    assert await task_service.list_tasks(db, actor=worker) == []  # type: ignore[arg-type]

    # Admin assigns the worker in-place
    detail = await task_service.assign_task(
        db,  # type: ignore[arg-type]
        task_id=task_id,
        payload=TaskAssignRequest(assigned_to_id=worker_id, note="Assign GPS test task"),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    task.assigned_to = worker

    # Existing task updated in-place: same ID, deadline, priority, survey, version, team
    assert detail.id == task_id
    assert detail.assigned_to_id == worker_id
    assert detail.status == "assigned"
    assert detail.priority == "high"
    assert detail.deadline == deadline
    assert detail.survey_id == survey_id
    assert detail.survey_version_id == version_id
    assert detail.team_id == team_id
    assert any(isinstance(o, Notification) and o.user_id == worker_id for o in added_objects)
    assert not any(isinstance(o, Task) for o in added_objects)

    # Worker now sees the task in My Field Tasks
    worker_tasks = await task_service.list_tasks(db, actor=worker)  # type: ignore[arg-type]
    assert len(worker_tasks) == 1
    assert worker_tasks[0].id == task_id
    assert worker_tasks[0].assigned_to_id == worker_id
    assert worker_tasks[0].priority == "high"
    assert worker_tasks[0].deadline == deadline
    assert worker_tasks[0].survey_id == survey_id


async def test_reassigning_accepted_task_creates_worker_scoped_task_and_rejects_invalid_assignee() -> None:
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    worker2_id = uuid.uuid4()
    worker2 = SimpleNamespace(
        id=worker2_id,
        full_name="Worker 02",
        email="w2@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    deadline = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    survey_id = uuid.uuid4()
    version_id = uuid.uuid4()
    task = SimpleNamespace(
        id=uuid.uuid4(),
        survey_id=survey_id,
        survey=SimpleNamespace(title="Survey A"),
        survey_version_id=version_id,
        team_id=None,
        team=None,
        assigned_to_id=uuid.uuid4(),
        assigned_to=None,
        assigned_by_id=admin.id,
        location_id=None,
        location=None,
        title="Existing Accepted Task",
        instructions=None,
        priority="urgent",
        status="accepted",
        deadline=deadline,
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )

    lookup_user: dict[str, object | None] = {"user": worker2}

    task_rows = [task]

    class FakeReassignDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                values = stmt.compile().params.values()
                requested_id = next(
                    (value for value in values if value in {row.id for row in task_rows}),
                    None,
                )
                return next(
                    (row for row in task_rows if row.id == requested_id), task_rows[0]
                )
            if "FROM users" in sql:
                return lookup_user["user"]
            return None

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                group_id = next(iter(stmt.compile().params.values()), None)
                if "SELECT tasks.assigned_to_id" in sql:
                    return SimpleNamespace(
                        all=lambda: [
                            row.assigned_to_id
                            for row in task_rows
                            if row.assignment_group_id == group_id
                            and row.status not in {"cancelled", "completed"}
                        ]
                    )
                return SimpleNamespace(
                    all=lambda: [
                        row
                        for row in task_rows
                        if row.assignment_group_id == group_id
                        and row.status not in {"cancelled", "completed"}
                    ]
                )
            return SimpleNamespace(all=lambda: [])

        def add(self, obj):
            if isinstance(obj, Task):
                if obj.id is None:
                    obj.id = uuid.uuid4()
                if obj.created_at is None:
                    obj.created_at = now
                if obj.updated_at is None:
                    obj.updated_at = now
                task_rows.append(obj)
            elif isinstance(obj, TaskHistory):
                obj.id = uuid.uuid4()
                obj.created_at = now
                next(row for row in task_rows if row.id == obj.task_id).history.append(obj)

        async def flush(self):
            return None

        async def execute(self, _stmt):
            return None

        async def commit(self):
            return None

    db = FakeReassignDB()
    res = await task_service.assign_task(
        db,  # type: ignore[arg-type]
        task_id=task.id,
        payload=TaskAssignRequest(assigned_to_id=worker2_id),
        actor=admin,  # type: ignore[arg-type]
        ip_address=None,
    )
    assert res.status == "assigned"
    assert res.assigned_to_id == worker2_id
    assert res.id != task.id
    assert res.priority == "urgent"
    assert res.deadline == deadline
    assert res.survey_id == survey_id

    # Non-field-worker / inactive user rejected with 400
    lookup_user["user"] = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    with pytest.raises(HTTPException) as exc_bad_role:
        await task_service.assign_task(
            db,  # type: ignore[arg-type]
            task_id=task.id,
            payload=TaskAssignRequest(assigned_to_id=uuid.uuid4()),
            actor=admin,  # type: ignore[arg-type]
            ip_address=None,
        )
    assert exc_bad_role.value.status_code == 400


async def test_supervisor_cannot_assign_tasks_unless_explicitly_permitted() -> None:
    supervisor_id = uuid.uuid4()
    worker_id = uuid.uuid4()
    team_id = uuid.uuid4()
    survey_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    supervisor = SimpleNamespace(
        id=supervisor_id,
        email="supervisor@surveysphere.local",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
        can_create_survey_drafts=False,
    )
    worker = SimpleNamespace(
        id=worker_id,
        full_name="Punjab Field Worker 01",
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    task = SimpleNamespace(
        id=uuid.uuid4(),
        survey_id=survey_id,
        survey=SimpleNamespace(title="Punjab Survey"),
        survey_version_id=uuid.uuid4(),
        team_id=team_id,
        team=SimpleNamespace(name="Punjab Team"),
        assigned_to_id=None,
        assigned_to=None,
        assigned_by_id=uuid.uuid4(),
        location_id=None,
        location=None,
        title="Pending Field Task",
        instructions=None,
        priority="high",
        status="pending",
        deadline=None,
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )

    setting_state: dict[str, SystemSetting | None] = {"row": None}

    class FakeSupervisorAuthDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM system_settings" in sql:
                return setting_state["row"]
            if "FROM tasks" in sql:
                return task
            if "FROM users" in sql:
                return worker
            return None

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM teams" in sql:
                return SimpleNamespace(all=lambda: [team_id])
            if "FROM survey_assignments" in sql:
                return SimpleNamespace(all=lambda: [survey_id])
            return SimpleNamespace(all=lambda: [])

        def add(self, obj):
            if isinstance(obj, TaskHistory):
                obj.id = uuid.uuid4()
                obj.created_at = now
                task.history.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def execute(self, _stmt):
            return None

    db = FakeSupervisorAuthDB()

    # 1. Default (no setting row): Supervisor cannot assign
    perms_default = await task_service.get_task_permissions(db, actor=supervisor)  # type: ignore[arg-type]
    assert perms_default.can_assign_tasks is False
    with pytest.raises(HTTPException) as exc_sup_denied:
        await task_service.assign_task(
            db,  # type: ignore[arg-type]
            task_id=task.id,
            payload=TaskAssignRequest(assigned_to_id=worker_id),
            actor=supervisor,  # type: ignore[arg-type]
            ip_address=None,
        )
    assert exc_sup_denied.value.status_code == 403
    assert task.assigned_to_id is None

    # 2. Explicitly permitted via organization_defaults setting: Supervisor can assign within scope
    setting_state["row"] = SystemSetting(
        key="organization_defaults",
        value_json={"allow_supervisor_task_assignment": True},
    )
    perms_allowed = await task_service.get_task_permissions(db, actor=supervisor)  # type: ignore[arg-type]
    assert perms_allowed.can_assign_tasks is True
    detail = await task_service.assign_task(
        db,  # type: ignore[arg-type]
        task_id=task.id,
        payload=TaskAssignRequest(assigned_to_id=worker_id),
        actor=supervisor,  # type: ignore[arg-type]
        ip_address=None,
    )
    assert detail.assigned_to_id == worker_id
    assert detail.status == "assigned"


def test_field_worker_blocked_from_assign_endpoint_and_permissions_false() -> None:
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: worker
    client = TestClient(app)
    try:
        perm_res = client.get("/api/v1/tasks/permissions")
        assert perm_res.status_code == 200
        assert perm_res.json() == {"can_assign_tasks": False}

        assign_res = client.post(
            f"/api/v1/tasks/{uuid.uuid4()}/assign",
            json={"assigned_to_id": str(uuid.uuid4())},
        )
        assert assign_res.status_code == 403
    finally:
        app.dependency_overrides.clear()


async def test_recommend_workers_uses_workload_availability_area_and_performance() -> None:
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
    )
    w_strong = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Strong Worker",
        email="strong@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    w_busy = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Busy Worker",
        email="busy@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    loc_id = uuid.uuid4()
    target_loc = SimpleNamespace(id=loc_id, latitude=30.901, longitude=75.857)

    class FakeRecDB:
        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [w_busy, w_strong])

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM survey_locations" in sql:
                return target_loc
            if "count(tasks.id)" in sql:
                vals = list(stmt.compile().params.values())
                if "completed" in vals:
                    return 4 if w_strong.id in vals else 0
                return 0 if w_strong.id in vals else 3
            if "avg(survey_responses.quality_score)" in sql:
                vals = list(stmt.compile().params.values())
                return 92.0 if w_strong.id in vals else None
            if "FROM survey_responses" in sql:
                vals = list(stmt.compile().params.values())
                if w_strong.id in vals:
                    return SimpleNamespace(gps_latitude=30.902, gps_longitude=75.858)
                return None
            return None

    recs = await task_service.recommend_workers_for_task(
        FakeRecDB(),  # type: ignore[arg-type]
        actor=admin,  # type: ignore[arg-type]
        location_id=loc_id,
        priority="high",
    )
    assert len(recs) == 2
    assert recs[0].worker_id == w_strong.id
    assert recs[0].score > recs[1].score
    assert any("Completed tasks: 4" in r for r in recs[0].reasons)
    assert any("Avg quality score: 92.0/100" in r for r in recs[0].reasons)
    assert any("km from survey zone" in r for r in recs[0].reasons)
    assert not any("Completed tasks:" in r for r in recs[1].reasons)


async def test_parent_campaign_validation_rejects_mismatched_survey_and_accepts_child_survey() -> None:
    main_campaign_id = uuid.uuid4()
    other_campaign_id = uuid.uuid4()
    child_survey_id = uuid.uuid4()

    main_campaign = SimpleNamespace(id=main_campaign_id, title="Main Punjab Campaign", parent_survey_id=None)
    other_campaign = SimpleNamespace(id=other_campaign_id, title="Other State Campaign", parent_survey_id=None)
    child_survey = SimpleNamespace(
        id=child_survey_id,
        title="Household Questionnaire v2",
        parent_survey_id=main_campaign_id,
    )

    class FakeCampaignDB:
        async def scalar(self, stmt):
            vals = list(stmt.compile().params.values())
            if main_campaign_id in vals:
                return main_campaign
            if other_campaign_id in vals:
                return other_campaign
            return None

    db = FakeCampaignDB()

    resolved = await task_service._resolve_and_validate_parent_campaign(
        db,  # type: ignore[arg-type]
        survey=child_survey,  # type: ignore[arg-type]
        requested_parent_id=main_campaign_id,
    )
    assert resolved.id == main_campaign_id

    standalone = await task_service._resolve_and_validate_parent_campaign(
        db,  # type: ignore[arg-type]
        survey=main_campaign,  # type: ignore[arg-type]
        requested_parent_id=main_campaign_id,
    )
    assert standalone.id == main_campaign_id

    with pytest.raises(HTTPException) as exc:
        await task_service._resolve_and_validate_parent_campaign(
            db,  # type: ignore[arg-type]
            survey=child_survey,  # type: ignore[arg-type]
            requested_parent_id=other_campaign_id,
        )
    assert exc.value.status_code == 400


def test_serialize_task_compatible_with_minimal_mock_without_parent_fields() -> None:
    now = datetime.now(timezone.utc)
    survey_id = uuid.uuid4()
    minimal_task = SimpleNamespace(
        id=uuid.uuid4(),
        survey_id=survey_id,
        survey=SimpleNamespace(id=survey_id, title="Legacy Mock Survey"),
        survey_version_id=uuid.uuid4(),
        team_id=None,
        team=None,
        assigned_to_id=None,
        assigned_to=None,
        location_id=None,
        location=None,
        title="Legacy Mock Task",
        instructions=None,
        priority="medium",
        status="pending",
        deadline=None,
        completed_at=None,
        created_at=now,
        updated_at=now,
    )
    summary = task_service._serialize_task(minimal_task)  # type: ignore[arg-type]
    assert summary.parent_campaign_id == survey_id
    assert summary.parent_campaign_title == "Legacy Mock Survey"


async def test_assign_task_queues_email_with_campaign_details_and_prevents_duplicates(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.models.audit import AuditLog
    from app.models.task import TaskHistory

    now = datetime.now(timezone.utc)
    deadline = datetime(2026, 12, 20, 17, 0, tzinfo=timezone.utc)
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Admin User",
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
    )
    worker_id = uuid.uuid4()
    worker = SimpleNamespace(
        id=worker_id,
        full_name="Gurpreet Singh",
        email="gurpreet.qa@gmail.com",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    main_campaign_id = uuid.uuid4()
    survey_id = uuid.uuid4()
    loc_id = uuid.uuid4()
    task_id = uuid.uuid4()

    task = SimpleNamespace(
        id=task_id,
        survey_id=survey_id,
        parent_campaign_id=main_campaign_id,
        parent_campaign=SimpleNamespace(id=main_campaign_id, title="Punjab Main Campaign"),
        survey=SimpleNamespace(id=survey_id, title="Household Questionnaire", parent_survey_id=main_campaign_id),
        survey_version_id=uuid.uuid4(),
        team_id=uuid.uuid4(),
        team=SimpleNamespace(name="Ludhiana Team", supervisor=SimpleNamespace(full_name="Sup Alpha")),
        assigned_to_id=None,
        assigned_to=None,
        assigned_by_id=admin.id,
        location_id=loc_id,
        location=SimpleNamespace(
            id=loc_id,
            name="Ward 5 Zone",
            district="Ludhiana",
            constituency="Ludhiana West",
            latitude=30.9,
            longitude=75.85,
            radius_meters=500,
        ),
        title="Ward 5 Household Survey",
        instructions="Visit 20 households",
        priority="high",
        status="pending",
        deadline=deadline,
        start_at=None,
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )
    sent_emails: list[dict] = []
    audit_logs: list[AuditLog] = []

    class FakeTaskEmailDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM tasks" in sql:
                return task
            if "FROM users" in sql:
                return worker
            return None

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM audit_logs" in sql:
                return SimpleNamespace(all=lambda: list(reversed(audit_logs)))
            return SimpleNamespace(all=lambda: [])

        def add(self, obj):
            if isinstance(obj, TaskHistory):
                obj.id = uuid.uuid4()
                obj.created_at = now
                task.history.append(obj)
            elif isinstance(obj, AuditLog):
                obj.id = len(audit_logs) + 1
                obj.created_at = now
                audit_logs.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

    async def fake_enqueue_task_email(_db, **kwargs):
        sent_emails.append(kwargs)
        return None

    monkeypatch.setattr(task_service, "enqueue_email", fake_enqueue_task_email)
    async def report_pending_statuses(_db, task_ids):
        return {str(task_ids[0]): ("pending", None)}

    monkeypatch.setattr(task_service, "_load_task_notification_statuses", report_pending_statuses)
    db = FakeTaskEmailDB()

    detail = await task_service.assign_task(
        db,  # type: ignore[arg-type]
        task_id=task_id,
        payload=TaskAssignRequest(assigned_to_id=worker_id),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assignment_emails = [row for row in sent_emails if row["event_type"] == "task_assigned"]
    assert len(assignment_emails) == 1
    assert assignment_emails[0]["recipient_email"] == "gurpreet.qa@gmail.com"
    assert "Punjab Main Campaign" in assignment_emails[0]["body"]
    assert "Household Questionnaire" in assignment_emails[0]["body"]
    assert "Ludhiana" in assignment_emails[0]["body"]
    assert "Ludhiana West" in assignment_emails[0]["body"]
    assert detail.notification_status == "pending"
    assert detail.assigned_to_email == "gurpreet.qa@gmail.com"

    # Re-assigning the same worker does NOT queue a duplicate assignment email.
    await task_service.assign_task(
        db,  # type: ignore[arg-type]
        task_id=task_id,
        payload=TaskAssignRequest(assigned_to_id=worker_id),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert len([row for row in sent_emails if row["event_type"] == "task_assigned"]) == 1

    # An explicit retry creates a new outbox delivery, pending SMTP confirmation.
    await task_service.resend_task_assignment_notification(
        db,  # type: ignore[arg-type]
        task_id=task_id,
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert len([row for row in sent_emails if row["event_type"] == "task_assigned"]) == 2


def test_worker_assignment_visibility_and_cross_worker_isolation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Real FastAPI route integration test for worker task list, detail, and cross-worker 403."""
    from datetime import timedelta
    from types import SimpleNamespace
    import uuid
    from fastapi.testclient import TestClient
    from app.core.database import get_db
    from app.core.permissions import get_current_user
    from app.main import app
    from app.services import task_service

    worker_a_id = uuid.uuid4()
    worker_b_id = uuid.uuid4()
    task_id = uuid.uuid4()
    survey_id = uuid.uuid4()
    parent_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    worker_a = SimpleNamespace(
        id=worker_a_id,
        email="worker.a@gmail.com",
        full_name="Worker A",
        role=SimpleNamespace(name="field_worker"),
        is_active=True,
    )
    worker_b = SimpleNamespace(
        id=worker_b_id,
        email="worker.b@gmail.com",
        full_name="Worker B",
        role=SimpleNamespace(name="field_worker"),
        is_active=True,
    )
    task_obj = SimpleNamespace(
        id=task_id,
        survey_id=survey_id,
        parent_campaign_id=parent_id,
        parent_campaign=SimpleNamespace(id=parent_id, title="Punjab Main Campaign"),
        survey=SimpleNamespace(
            id=survey_id,
            title="Household Form",
            parent_survey_id=parent_id,
            parent_survey=SimpleNamespace(id=parent_id, title="Punjab Main Campaign"),
        ),
        survey_version_id=uuid.uuid4(),
        team_id=None,
        team=None,
        assigned_to_id=worker_a_id,
        assigned_to=worker_a,
        assigned_by_id=uuid.uuid4(),
        location_id=uuid.uuid4(),
        location=SimpleNamespace(
            name="Ward 7",
            area_name="Ward 7",
            district="Amritsar",
            constituency="Amritsar North",
            latitude=31.634,
            longitude=74.872,
            radius_meters=500,
        ),
        title="Cover Ward 7 Households",
        instructions="Verify all 20 households",
        priority="high",
        status="assigned",
        deadline=now + timedelta(days=2),
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )

    class RouteDB:
        async def scalar(self, _stmt):
            return task_obj

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [task_obj])

    async def override_db():
        yield RouteDB()

    async def fake_notif_statuses(_db, _task_ids):
        return {str(task_id): ("sent", None)}

    monkeypatch.setattr(task_service, "_load_task_notification_statuses", fake_notif_statuses)

    current_actor = {"user": worker_a}
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: current_actor["user"]
    try:
        client = TestClient(app)
        list_resp = client.get("/api/v1/tasks")
        assert list_resp.status_code == 200
        items = list_resp.json()
        assert len(items) == 1
        assert items[0]["title"] == "Cover Ward 7 Households"
        assert items[0]["parent_campaign_title"] == "Punjab Main Campaign"
        assert items[0]["location_district"] == "Amritsar"
        assert items[0]["location_constituency"] == "Amritsar North"
        assert items[0]["assigned_to_email"] == "worker.a@gmail.com"
        assert items[0]["notification_status"] == "sent"

        detail_resp = client.get(f"/api/v1/tasks/{task_id}")
        assert detail_resp.status_code == 200
        assert detail_resp.json()["instructions"] == "Verify all 20 households"

        current_actor["user"] = worker_b
        forbidden_resp = client.get(f"/api/v1/tasks/{task_id}")
        assert forbidden_resp.status_code == 403
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_assign_task_commits_before_sending_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Task assignment must commit to DB before dispatching SMTP email."""
    from types import SimpleNamespace
    import uuid
    from app.schemas.tasks import TaskAssignRequest
    from app.services import task_service

    events: list[str] = []
    admin_id = uuid.uuid4()
    worker_id = uuid.uuid4()
    task_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    admin = SimpleNamespace(
        id=admin_id,
        email="admin@surveysphere.local",
        full_name="Admin",
        role=SimpleNamespace(name="admin"),
        is_active=True,
    )
    worker = SimpleNamespace(
        id=worker_id,
        email="worker.commit@gmail.com",
        full_name="Worker Commit",
        role=SimpleNamespace(name="field_worker"),
        is_active=True,
    )
    task = SimpleNamespace(
        id=task_id,
        survey_id=uuid.uuid4(),
        parent_campaign_id=None,
        parent_campaign=None,
        survey=SimpleNamespace(id=uuid.uuid4(), title="Form", parent_survey_id=None, parent_survey=None),
        survey_version_id=uuid.uuid4(),
        team_id=None,
        team=None,
        assigned_to_id=None,
        assigned_to=None,
        assigned_by_id=admin_id,
        location_id=None,
        location=None,
        title="Verify Commit Order",
        instructions=None,
        priority="medium",
        status="pending",
        deadline=None,
        completed_at=None,
        created_at=now,
        updated_at=now,
        history=[],
    )

    class OrderDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM notification_preferences" in sql:
                return None
            if "FROM users" in sql:
                return worker
            return task

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [])

        def add(self, _obj):
            return None

        async def flush(self):
            return None

        async def commit(self):
            events.append("commit")

    async def fake_enqueue(_db, **_kwargs):
        events.append("enqueue_email")

    monkeypatch.setattr(task_service, "enqueue_email", fake_enqueue)

    await task_service.assign_task(
        OrderDB(),  # type: ignore[arg-type]
        task_id=task_id,
        payload=TaskAssignRequest(assigned_to_id=worker_id),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert events.index("enqueue_email") < events.index("commit")


@pytest.mark.asyncio
async def test_offline_sync_validates_required_questions_and_approved_lock() -> None:
    """Offline sync rejects missing required answers as conflict; approved responses cannot be resubmitted."""
    from types import SimpleNamespace
    import uuid
    from fastapi import HTTPException
    from app.schemas.responses import OfflineSyncBatchRequest, OfflineSyncItem, ResponseSubmitPayload
    from app.services import response_service

    worker_id = uuid.uuid4()
    version_id = uuid.uuid4()
    task_id = uuid.uuid4()
    req_q_id = uuid.uuid4()
    worker = SimpleNamespace(id=worker_id, full_name="W", email="w@gmail.com")
    task = SimpleNamespace(
        id=task_id,
        assigned_to_id=worker_id,
        status="assigned",
        survey_version_id=version_id,
    )
    required_q = SimpleNamespace(
        id=req_q_id, text="Household Head Name", is_required=True, conditions=None
    )

    class SyncDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM survey_responses" in sql:
                return None
            if "FROM tasks" in sql:
                return task
            return None

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [required_q])

        async def commit(self):
            return None

    batch = OfflineSyncBatchRequest(
        items=[
            OfflineSyncItem(
                idempotency_key=uuid.uuid4(),
                task_id=task_id,
                survey_version_id=version_id,
                answers=[],
            )
        ]
    )
    res = await response_service.sync_offline_batch(
        SyncDB(),  # type: ignore[arg-type]
        payload=batch,
        worker=worker,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert len(res.results) == 1
    assert res.results[0].status == "conflict"

    class ApprovedRespDB:
        async def scalar(self, _stmt):
            return SimpleNamespace(id=uuid.uuid4(), worker_id=worker_id, status="approved")

    with pytest.raises(HTTPException) as exc_locked:
        await response_service.submit_response(
            ApprovedRespDB(),  # type: ignore[arg-type]
            response_id=uuid.uuid4(),
            payload=ResponseSubmitPayload(answers=[]),
            worker=worker,  # type: ignore[arg-type]
            ip_address="127.0.0.1",
        )
    assert exc_locked.value.status_code == 400
