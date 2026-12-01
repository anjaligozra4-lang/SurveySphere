import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.core.permissions import ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app


def test_non_admin_blocked_from_admin_and_user_endpoints() -> None:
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
        assert client.get("/api/v1/users").status_code == 403
        assert client.get("/api/v1/teams").status_code == 403
        assert client.get("/api/v1/admin/overview").status_code == 403
        assert client.get("/api/v1/admin/audit-logs").status_code == 403
        assert client.get("/api/v1/admin/settings").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_supervisor_blocked_from_user_creation_and_team_deactivation() -> None:
    supervisor = SimpleNamespace(
        id=uuid.uuid4(),
        email="sup@surveysphere.local",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: supervisor
    client = TestClient(app)

    try:
        assert client.get("/api/v1/users").status_code == 403
        assert client.get("/api/v1/admin/settings").status_code == 403
        res = client.patch(
            f"/api/v1/teams/{uuid.uuid4()}",
            json={"is_active": False},
        )
        assert res.status_code == 403
    finally:
        app.dependency_overrides.clear()
