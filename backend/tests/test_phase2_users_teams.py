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


async def test_invite_field_worker_real_email_duplicate_and_activation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import datetime, timezone
    from app.models.auth import PasswordResetToken
    from app.models.rbac import Role
    from app.models.team import TeamMember
    from app.models.user import User
    from app.schemas.users import WorkerInviteRequest
    from app.services import auth_service, user_service
    from app.core.security import hash_token, verify_password

    now = datetime.now(timezone.utc)
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name=ROLE_ADMIN),
    )
    sup = SimpleNamespace(id=uuid.uuid4(), full_name="Supervisor One")
    team_id = uuid.uuid4()
    team = SimpleNamespace(id=team_id, name="Ludhiana Field Team", supervisor=sup)
    worker_role = Role(id=uuid.uuid4(), name=ROLE_FIELD_WORKER)

    users_store: list[User] = []
    tokens_store: list[PasswordResetToken] = []
    members_store: list[TeamMember] = []
    sent_invites: list[dict] = []

    class FakeInviteDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            vals = list(stmt.compile().params.values())
            if "FROM users" in sql:
                for u in users_store:
                    if u.email in vals or u.id in vals:
                        return u
                return None
            if "FROM roles" in sql:
                return worker_role
            if "FROM teams" in sql:
                return team if team_id in vals else None
            if "FROM password_reset_tokens" in sql:
                for t in reversed(tokens_store):
                    if t.token_hash in vals:
                        return t
                return None
            return None

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [])

        async def execute(self, _stmt):
            for m in members_store:
                m.is_active = True

        def add(self, obj):
            if isinstance(obj, User):
                obj.id = uuid.uuid4()
                obj.role = worker_role
                obj.created_at = now
                obj.last_login_at = None
                users_store.append(obj)
            elif isinstance(obj, PasswordResetToken):
                obj.id = uuid.uuid4()
                tokens_store.append(obj)
            elif isinstance(obj, TeamMember):
                obj.id = uuid.uuid4()
                members_store.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

    async def fake_send_invite(**kwargs):
        sent_invites.append(kwargs)
        return True, None

    monkeypatch.setattr(user_service, "send_worker_invitation_email", fake_send_invite)
    db = FakeInviteDB()

    inv = await user_service.invite_field_worker(
        db,  # type: ignore[arg-type]
        payload=WorkerInviteRequest(
            full_name="Gurpreet Singh",
            email="gurpreet.qa@gmail.com",
            phone="+919876543210",
            team_id=team_id,
        ),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert inv.email == "gurpreet.qa@gmail.com"
    assert inv.is_active is False
    assert inv.invitation_status == "pending"
    assert inv.email_sent is True
    assert inv.team_name == "Ludhiana Field Team"
    assert inv.supervisor_name == "Supervisor One"
    assert len(sent_invites) == 1
    assert sent_invites[0]["recipient_email"] == "gurpreet.qa@gmail.com"

    # Duplicate email rejected with 409
    with pytest.raises(HTTPException) as exc:
        await user_service.invite_field_worker(
            db,  # type: ignore[arg-type]
            payload=WorkerInviteRequest(
                full_name="Duplicate",
                email="GURPREET.QA@gmail.com",
                team_id=team_id,
            ),
            actor=admin,  # type: ignore[arg-type]
            ip_address="127.0.0.1",
        )
    assert exc.value.status_code == 409

    # Worker activates account and sets password via invitation link token
    raw_token = sent_invites[0]["activation_link"].split("token=")[-1]
    assert tokens_store[0].token_hash == hash_token(raw_token)
    await auth_service.reset_password_with_token(
        db,  # type: ignore[arg-type]
        raw_token=raw_token,
        new_password="WorkerSetPass!2026",
        ip_address="127.0.0.1",
    )
    assert users_store[0].is_active is True
    assert verify_password("WorkerSetPass!2026", users_store[0].password_hash) is True
    assert members_store[0].is_active is True


@pytest.mark.asyncio
async def test_create_user_enqueues_welcome_email_in_outbox(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Admin user creation must enqueue a welcome email to the user's email without exposing password."""
    from datetime import datetime, timezone
    from types import SimpleNamespace
    import uuid
    from app.models.rbac import Role
    from app.models.user import User
    from app.schemas.users import UserCreateRequest
    from app.services import email_outbox_service, user_service

    now = datetime.now(timezone.utc)
    worker_role = Role(id=uuid.uuid4(), name="field_worker")
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name="admin"),
    )
    queued_emails: list[dict] = []

    class FakeCreateUserDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM users" in sql:
                return None
            if "FROM roles" in sql:
                return worker_role
            return None

        def add(self, obj):
            if isinstance(obj, User):
                obj.id = uuid.uuid4()
                obj.role = worker_role
                obj.created_at = now
                obj.last_login_at = None

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

    async def fake_enqueue(_db, **kwargs):
        queued_emails.append(kwargs)

    monkeypatch.setattr(email_outbox_service, "enqueue_email", fake_enqueue)

    created = await user_service.create_user(
        FakeCreateUserDB(),  # type: ignore[arg-type]
        payload=UserCreateRequest(
            email="anjaligozra4@gmail.com",
            full_name="Test Field Worker",
            password="WorkerSecret!2026",
            role="field_worker",
            is_active=True,
        ),
        actor=admin,  # type: ignore[arg-type]
        ip_address="127.0.0.1",
    )
    assert created.email == "anjaligozra4@gmail.com"
    assert len(queued_emails) == 1
    assert queued_emails[0]["event_type"] == "user_account_created"
    assert queued_emails[0]["recipient_email"] == "anjaligozra4@gmail.com"
    assert "WorkerSecret!2026" not in queued_emails[0]["body"]
