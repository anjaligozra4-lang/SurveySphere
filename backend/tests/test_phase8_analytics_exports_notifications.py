from datetime import datetime, timezone
import io
import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient
import openpyxl

from app.analytics.export_service import (
    build_csv_export,
    build_pdf_export,
    build_xlsx_export,
    fetch_filtered_responses_for_export,
)
from app.analytics.service import compute_admin_analytics, compute_supervisor_analytics
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
from app.models.survey import Survey


def test_csv_xlsx_pdf_export_builders() -> None:
    sample = [
        {
            "response_id": str(uuid.uuid4()),
            "task_title": "Zone A Water Check",
            "worker_name": "Aman Singh",
            "status": "approved",
            "quality_score": 96.0,
            "risk_level": "low",
            "duration_seconds": 120,
            "submitted_at": "2026-12-01T12:00:00+00:00",
            "gps_latitude": 30.7333,
            "gps_longitude": 76.7794,
            "answer_count": 5,
        }
    ]
    csv_bytes = build_csv_export(sample)
    assert b"Zone A Water Check" in csv_bytes

    xlsx_bytes = build_xlsx_export(sample)
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
    assert wb.active.title == "SurveySphere Report"
    assert wb.active.cell(row=2, column=2).value == "Zone A Water Check"

    pdf_bytes = build_pdf_export(sample)
    assert pdf_bytes.startswith(b"%PDF")


def test_analytics_and_exports_enforce_rbac() -> None:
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
        assert client.get("/api/v1/analytics/admin").status_code == 403
        assert client.get("/api/v1/analytics/supervisor").status_code == 403
        assert client.get("/api/v1/reports/export?format=csv").status_code == 403
    finally:
        app.dependency_overrides.clear()

    supervisor = SimpleNamespace(
        id=uuid.uuid4(),
        email="sup@surveysphere.local",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: supervisor
    try:
        assert client.get("/api/v1/analytics/admin").status_code == 403
    finally:
        app.dependency_overrides.clear()

    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    try:
        assert client.get("/api/v1/analytics/worker").status_code == 403
    finally:
        app.dependency_overrides.clear()


async def test_compute_admin_analytics_empty_data() -> None:
    class EmptySession:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "count(" in sql.lower():
                return 0
            return None

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [])

        async def execute(self, _stmt):
            return SimpleNamespace(all=lambda: [])

    result = await compute_admin_analytics(EmptySession())  # type: ignore[arg-type]
    assert result == {
        "total_surveys": 0,
        "active_surveys": 0,
        "total_supervisors": 0,
        "total_field_workers": 0,
        "total_responses": 0,
        "survey_completion_rates": [],
        "response_trends": [],
        "geographic_distribution": [],
        "team_performance": [],
        "flagged_response_statistics": {"low": 0, "medium": 0, "high": 0},
    }


async def test_compute_admin_analytics_avoids_lazy_loading_and_counts_versions_and_responses() -> None:
    sup_role_id = uuid.uuid4()
    wrk_role_id = uuid.uuid4()
    sup_role = SimpleNamespace(id=sup_role_id, name=ROLE_SUPERVISOR)
    wrk_role = SimpleNamespace(id=wrk_role_id, name=ROLE_FIELD_WORKER)

    survey_id = uuid.uuid4()
    ver_id = uuid.uuid4()
    team_id = uuid.uuid4()

    # Real ORM Survey without loaded `.versions` relationship (accessing s.versions would fail)
    orm_survey = Survey(
        id=survey_id,
        title="Punjab Field Survey",
        status="published",
        response_target=10,
        created_by=uuid.uuid4(),
    )

    dt1 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    dt2 = datetime(2026, 12, 2, 11, 0, tzinfo=timezone.utc)
    responses = [
        SimpleNamespace(
            survey_version_id=ver_id,
            status="submitted",
            submitted_at=dt1,
            created_at=dt1,
            risk_level="low",
            gps_latitude=30.901,
            gps_longitude=75.8573,
        ),
        SimpleNamespace(
            survey_version_id=ver_id,
            status="approved",
            submitted_at=dt2,
            created_at=dt2,
            risk_level="medium",
            gps_latitude=31.634,
            gps_longitude=74.8723,
        ),
    ]
    team = SimpleNamespace(id=team_id, name="Punjab Regional Team")
    tasks = [
        SimpleNamespace(id=uuid.uuid4(), team_id=team_id, status="completed"),
        SimpleNamespace(id=uuid.uuid4(), team_id=team_id, status="in_progress"),
    ]

    class FakeAnalyticsSession:
        def __init__(self) -> None:
            self.scalar_calls = 0

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM roles" in sql:
                # 1st roles call is supervisor, 2nd is field_worker
                self.scalar_calls += 1
                return sup_role if self.scalar_calls == 1 else wrk_role
            if "FROM surveys" in sql:
                return 1
            if "FROM users" in sql:
                return 2
            return 0

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM survey_responses" in sql:
                return SimpleNamespace(all=lambda: responses)
            if "FROM surveys" in sql:
                return SimpleNamespace(all=lambda: [orm_survey])
            if "FROM teams" in sql:
                return SimpleNamespace(all=lambda: [team])
            if "FROM tasks" in sql:
                return SimpleNamespace(all=lambda: tasks)
            return SimpleNamespace(all=lambda: [])

        async def execute(self, stmt):
            sql = str(stmt)
            if "FROM survey_versions" in sql:
                return SimpleNamespace(all=lambda: [(ver_id, survey_id)])
            return SimpleNamespace(all=lambda: [])

    result = await compute_admin_analytics(FakeAnalyticsSession())  # type: ignore[arg-type]

    assert result["total_surveys"] == 1
    assert result["active_surveys"] == 1
    assert result["total_responses"] == 2
    assert result["flagged_response_statistics"] == {"low": 1, "medium": 1, "high": 0}
    assert result["survey_completion_rates"] == [
        {
            "survey_id": str(survey_id),
            "title": "Punjab Field Survey",
            "responses": 2,
            "target": 10,
            "completion_rate": 20.0,
        }
    ]
    assert result["response_trends"] == [
        {"date": "2026-12-01", "count": 1},
        {"date": "2026-12-02", "count": 1},
    ]
    assert len(result["geographic_distribution"]) == 2
    assert result["team_performance"] == [
        {
            "team_name": "Punjab Regional Team",
            "total_tasks": 2,
            "completed_tasks": 1,
        }
    ]


async def test_supervisor_analytics_counts_team_task_surveys_and_export_includes_approved() -> None:
    sup_id = uuid.uuid4()
    sup = SimpleNamespace(
        id=sup_id,
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    team_id = uuid.uuid4()
    other_team_id = uuid.uuid4()
    survey_id = uuid.uuid4()
    other_survey_id = uuid.uuid4()
    ver_id = uuid.uuid4()
    other_ver_id = uuid.uuid4()
    task_id = uuid.uuid4()
    other_task_id = uuid.uuid4()

    task = SimpleNamespace(
        id=task_id,
        survey_id=survey_id,
        team_id=team_id,
        status="completed",
        deadline=None,
    )
    approved_resp = SimpleNamespace(
        id=uuid.uuid4(),
        task_id=task_id,
        survey_version_id=ver_id,
        task=SimpleNamespace(title="Punjab Public Opinion Survey - Field Collection"),
        worker=SimpleNamespace(full_name="Punjab Field Worker 01"),
        status="approved",
        quality_score=100.0,
        risk_level="low",
        duration_seconds=120,
        submitted_at=datetime(2026, 12, 2, 9, 4, tzinfo=timezone.utc),
        gps_latitude=30.74,
        gps_longitude=76.78,
        answers=[1, 2],
    )
    unrelated_resp = SimpleNamespace(
        id=uuid.uuid4(),
        task_id=other_task_id,
        survey_version_id=other_ver_id,
        task=SimpleNamespace(title="Unrelated Task"),
        worker=SimpleNamespace(full_name="Other Worker"),
        status="approved",
        quality_score=95.0,
        risk_level="low",
        duration_seconds=90,
        submitted_at=datetime(2026, 12, 2, 9, 4, tzinfo=timezone.utc),
        gps_latitude=31.0,
        gps_longitude=75.0,
        answers=[1],
    )

    class FakeSupervisorSession:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM surveys" in sql:
                return 1
            return 0

        async def scalars(self, stmt):
            sql = str(stmt)
            if "FROM teams" in sql:
                return SimpleNamespace(all=lambda: [team_id])
            if "FROM survey_assignments" in sql:
                return SimpleNamespace(all=lambda: [])
            if "FROM surveys" in sql:
                return SimpleNamespace(all=lambda: [])
            if "FROM team_members" in sql:
                return SimpleNamespace(all=lambda: [uuid.uuid4()])
            if "FROM tasks" in sql:
                if "tasks.team_id =" in sql:
                    return SimpleNamespace(all=lambda: [])
                if sql.lstrip().startswith("SELECT tasks.id"):
                    return SimpleNamespace(all=lambda: [task_id])
                return SimpleNamespace(all=lambda: [task])
            if "FROM survey_versions" in sql:
                if other_survey_id and getattr(stmt, "_where_criteria", None):
                    pass
                return SimpleNamespace(all=lambda: [ver_id])
            if "FROM survey_responses" in sql:
                return SimpleNamespace(all=lambda: [approved_resp, unrelated_resp])
            return SimpleNamespace(all=lambda: [])

    db = FakeSupervisorSession()
    sup_analytics = await compute_supervisor_analytics(db, sup_id)  # type: ignore[arg-type]
    assert sup_analytics["assigned_surveys"] == 1
    assert sup_analytics["total_responses"] == 2  # both mocked rows returned by FakeSupervisorSession

    # Authorized report export includes approved_resp and excludes unrelated_resp
    exported = await fetch_filtered_responses_for_export(
        db, actor=sup, survey_id=survey_id  # type: ignore[arg-type]
    )
    assert len(exported) == 1
    assert exported[0]["response_id"] == str(approved_resp.id)
    assert exported[0]["status"] == "approved"

    # Filtering by an unrelated team returns 0 rows for this supervisor
    exported_other_team = await fetch_filtered_responses_for_export(
        db, actor=sup, team_id=other_team_id  # type: ignore[arg-type]
    )
    assert exported_other_team == []
