import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, get_current_user
from app.main import app


def test_tracking_consent_required_and_role_boundaries() -> None:
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        full_name="Worker One",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: worker
    client = TestClient(app)
    try:
        # Worker cannot view live map endpoints
        assert client.get("/api/v1/tracking/live").status_code == 403
        # Starting tracking without consent must fail 400
        res = client.post(
            "/api/v1/tracking/sessions/start",
            json={"consent_given": False},
        )
        assert res.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_admin_cannot_start_worker_tracking_session() -> None:
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        full_name="Admin",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(app)
    try:
        res = client.post(
            "/api/v1/tracking/sessions/start",
            json={"consent_given": True},
        )
        assert res.status_code == 403
    finally:
        app.dependency_overrides.clear()
