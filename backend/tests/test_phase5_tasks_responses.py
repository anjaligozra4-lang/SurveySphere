import uuid
from types import SimpleNamespace

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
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
