import io
import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient
import openpyxl

from app.analytics.export_service import build_csv_export, build_pdf_export, build_xlsx_export
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app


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
