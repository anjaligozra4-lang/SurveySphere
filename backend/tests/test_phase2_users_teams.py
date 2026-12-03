from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
import uuid

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
from app.schemas.teams import TeamUpdateRequest
from app.services import team_service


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


def test_supervisor_blocked_from_assigning_or_unassigning_supervisor() -> None:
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
        res_assign = client.patch(
            f"/api/v1/teams/{uuid.uuid4()}",
            json={"supervisor_id": str(uuid.uuid4())},
        )
        assert res_assign.status_code == 403

        res_unassign = client.patch(
            f"/api/v1/teams/{uuid.uuid4()}",
            json={"supervisor_id": None},
        )
        assert res_unassign.status_code == 403
    finally:
        app.dependency_overrides.clear()


async def test_validate_supervisor_rejects_non_supervisor_or_inactive() -> None:
    db = AsyncMock()
    db.scalar.return_value = None
    with pytest.raises(HTTPException) as exc_missing:
        await team_service._validate_supervisor(db, uuid.uuid4())
    assert exc_missing.value.status_code == 400

    worker = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
    )
    db.scalar.return_value = worker
    with pytest.raises(HTTPException) as exc_wrong_role:
        await team_service._validate_supervisor(db, worker.id)
    assert exc_wrong_role.value.status_code == 400


async def test_update_team_assigns_replaces_and_unassigns_supervisor_preserving_fields(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(timezone.utc)
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
    )
    sup_a = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Supervisor Alpha",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    sup_b = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Supervisor Beta",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    team = SimpleNamespace(
        id=uuid.uuid4(),
        name="Punjab Regional Team",
        description="Coverage zone",
        supervisor_id=None,
        supervisor=None,
        is_active=True,
        created_at=now,
        updated_at=now,
    )

    db = AsyncMock()
    db.scalar = AsyncMock(return_value=0)
    db.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: []))

    monkeypatch.setattr(team_service, "get_team_for_actor", AsyncMock(return_value=team))
    monkeypatch.setattr(team_service, "record_audit_log", AsyncMock())

    async def fake_validate_sup(_db, sid: uuid.UUID):
        if sid == sup_a.id:
            return sup_a
        if sid == sup_b.id:
            return sup_b
        raise HTTPException(status_code=400, detail="Selected user must be an active Supervisor")

    monkeypatch.setattr(team_service, "_validate_supervisor", fake_validate_sup)

    # 1. Assign Supervisor A
    res1 = await team_service.update_team(
        db,
        team_id=team.id,
        payload=TeamUpdateRequest(supervisor_id=sup_a.id),
        actor=admin,
        ip_address=None,
    )
    assert res1.supervisor_id == sup_a.id
    assert res1.supervisor_name == "Supervisor Alpha"
    assert res1.name == "Punjab Regional Team"
    assert res1.is_active is True

    # 2. Replace with Supervisor B
    res2 = await team_service.update_team(
        db,
        team_id=team.id,
        payload=TeamUpdateRequest(supervisor_id=sup_b.id),
        actor=admin,
        ip_address=None,
    )
    assert res2.supervisor_id == sup_b.id
    assert res2.supervisor_name == "Supervisor Beta"

    # 3. Toggle is_active omitting supervisor_id preserves Supervisor B
    res3 = await team_service.update_team(
        db,
        team_id=team.id,
        payload=TeamUpdateRequest(is_active=False),
        actor=admin,
        ip_address=None,
    )
    assert res3.is_active is False
    assert res3.supervisor_id == sup_b.id
    assert res3.supervisor_name == "Supervisor Beta"

    # 4. Unassign supervisor explicitly (supervisor_id: None)
    res4 = await team_service.update_team(
        db,
        team_id=team.id,
        payload=TeamUpdateRequest(supervisor_id=None),
        actor=admin,
        ip_address=None,
    )
    assert res4.supervisor_id is None
    assert res4.supervisor_name is None
    assert res4.is_active is False
