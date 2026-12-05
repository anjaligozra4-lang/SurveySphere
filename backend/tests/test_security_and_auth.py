import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import jwt
import pytest
from fastapi import Depends, FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.core.permissions import (
    ROLE_ADMIN,
    ROLE_FIELD_WORKER,
    ROLE_SUPERVISOR,
    get_current_user,
    require_admin,
    require_survey_draft_access,
)
from app.core.rate_limit import SlidingWindowRateLimiter
from app.schemas.auth import LoginRequest, UserSummary
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)


def test_argon2_password_hashing() -> None:
    hashed = hash_password("Str0ng!FieldSurvey#2026")
    assert hashed.startswith("$argon2")
    assert verify_password("Str0ng!FieldSurvey#2026", hashed) is True
    assert verify_password("wrong-password", hashed) is False


def test_jwt_access_and_refresh_separation() -> None:
    uid = uuid.uuid4()
    sid = uuid.uuid4()
    fid = uuid.uuid4()

    access = create_access_token(user_id=uid, role_name=ROLE_ADMIN, session_id=sid)
    refresh = create_refresh_token(
        user_id=uid,
        session_id=sid,
        family_id=fid,
        expires_delta=timedelta(days=7),
    )

    decoded_access = decode_access_token(access)
    assert decoded_access["sub"] == str(uid)
    assert decoded_access["role"] == ROLE_ADMIN
    assert decoded_access["sid"] == str(sid)

    decoded_refresh = decode_refresh_token(refresh)
    assert decoded_refresh["fid"] == str(fid)

    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(refresh)

    with pytest.raises(jwt.InvalidTokenError):
        decode_refresh_token(access)


def test_token_hash_is_deterministic_sha256() -> None:
    digest = hash_token("sample-secret-token")
    assert len(digest) == 64
    assert digest == hash_token("sample-secret-token")
    assert digest != hash_token("other-token")


def test_rate_limiter_blocks_and_resets() -> None:
    limiter = SlidingWindowRateLimiter(max_attempts=3, window_seconds=60)
    limiter.check("127.0.0.1:user@example.com")
    limiter.check("127.0.0.1:user@example.com")
    limiter.check("127.0.0.1:user@example.com")

    with pytest.raises(HTTPException) as exc:
        limiter.check("127.0.0.1:user@example.com")
    assert exc.value.status_code == 429

    limiter.reset("127.0.0.1:user@example.com")
    limiter.check("127.0.0.1:user@example.com")


def test_rbac_dependencies_enforce_roles_and_draft_flag() -> None:
    test_app = FastAPI()

    @test_app.get("/admin-only")
    async def admin_only(user=Depends(require_admin)):
        return {"ok": user.email}

    @test_app.get("/draft-access")
    async def draft_access(user=Depends(require_survey_draft_access)):
        return {"ok": user.email}

    def make_user(role_name: str, can_draft: bool = False):
        return SimpleNamespace(
            id=uuid.uuid4(),
            email=f"{role_name}@surveysphere.local",
            role=SimpleNamespace(name=role_name),
            is_active=True,
            can_create_survey_drafts=can_draft,
            created_at=datetime.now(timezone.utc),
        )

    client = TestClient(test_app)

    # Worker blocked from admin & draft endpoints
    test_app.dependency_overrides[get_current_user] = lambda: make_user(ROLE_FIELD_WORKER)
    assert client.get("/admin-only").status_code == 403
    assert client.get("/draft-access").status_code == 403

    # Supervisor without flag blocked from draft endpoint
    test_app.dependency_overrides[get_current_user] = lambda: make_user(ROLE_SUPERVISOR, False)
    assert client.get("/admin-only").status_code == 403
    assert client.get("/draft-access").status_code == 403

    # Supervisor with explicit flag allowed on draft endpoint, still blocked on admin
    test_app.dependency_overrides[get_current_user] = lambda: make_user(ROLE_SUPERVISOR, True)
    assert client.get("/admin-only").status_code == 403
    assert client.get("/draft-access").status_code == 200

    # Admin allowed on both
    test_app.dependency_overrides[get_current_user] = lambda: make_user(ROLE_ADMIN, True)
    assert client.get("/admin-only").status_code == 200
    assert client.get("/draft-access").status_code == 200


def test_login_request_accepts_local_and_normalizes_email() -> None:
    req = LoginRequest(email="  Admin@SurveySphere.LOCAL ", password="secret", remember_me=True)
    assert req.email == "admin@surveysphere.local"
    assert req.remember_me is True

    summary = UserSummary(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        full_name="Worker",
        role=ROLE_FIELD_WORKER,
        is_active=True,
        can_create_survey_drafts=False,
        created_at=datetime.now(timezone.utc),
    )
    assert summary.email == "worker@surveysphere.local"

    with pytest.raises(Exception):
        LoginRequest(email="invalid-email", password="secret")


async def test_authenticate_user_enforces_expected_role_and_preserves_normal_login() -> None:
    from app.models.auth import RefreshToken, UserSession
    from app.services import auth_service

    now = datetime.now(timezone.utc)
    pw_hash = hash_password("TestPass!2026")
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker.qa@surveysphere.local",
        full_name="QA Worker",
        phone=None,
        avatar_url=None,
        password_hash=pw_hash,
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
        last_login_at=None,
        created_at=now,
    )
    added: list[object] = []

    class FakeAuthDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM users" in sql:
                return worker
            return None

        def add(self, obj):
            if isinstance(obj, UserSession):
                obj.id = uuid.uuid4()
            if isinstance(obj, RefreshToken):
                obj.id = uuid.uuid4()
            added.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

    # Mismatched expected_role is rejected with 403 and no session is issued
    with pytest.raises(HTTPException) as exc:
        await auth_service.authenticate_user(
            FakeAuthDB(),  # type: ignore[arg-type]
            email="worker.qa@surveysphere.local",
            password="TestPass!2026",
            remember_me=False,
            expected_role=ROLE_ADMIN,
            ip_address="127.0.0.1",
            user_agent="pytest",
        )
    assert exc.value.status_code == 403
    assert not any(isinstance(o, UserSession) for o in added)

    # Matching expected_role succeeds
    res = await auth_service.authenticate_user(
        FakeAuthDB(),  # type: ignore[arg-type]
        email="worker.qa@surveysphere.local",
        password="TestPass!2026",
        remember_me=False,
        expected_role=ROLE_FIELD_WORKER,
        ip_address="127.0.0.1",
        user_agent="pytest",
    )
    assert res.user.role == ROLE_FIELD_WORKER
    assert res.access_token

    # Normal login without expected_role still succeeds
    res2 = await auth_service.authenticate_user(
        FakeAuthDB(),  # type: ignore[arg-type]
        email="worker.qa@surveysphere.local",
        password="TestPass!2026",
        remember_me=False,
        ip_address="127.0.0.1",
        user_agent="pytest",
    )
    assert res2.user.role == ROLE_FIELD_WORKER


async def test_forgot_password_complete_flow_and_edge_cases(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.models.auth import PasswordResetToken
    from app.services import auth_service, email_service

    now = datetime.now(timezone.utc)
    old_hash = hash_password("OldPass!2026")
    user = SimpleNamespace(
        id=uuid.uuid4(),
        email="reset.qa@surveysphere.local",
        password_hash=old_hash,
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    tokens: list[PasswordResetToken] = []
    sent_links: list[tuple[str, str]] = []

    class FakeResetDB:
        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM users" in sql:
                vals = list(stmt.compile().params.values())
                if user.email in vals or user.id in vals:
                    return user
                return None
            if "FROM password_reset_tokens" in sql:
                vals = list(stmt.compile().params.values())
                for t in reversed(tokens):
                    if t.token_hash in vals:
                        return t
                return None
            return None

        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [])

        async def execute(self, _stmt):
            return None

        def add(self, obj):
            if isinstance(obj, PasswordResetToken):
                obj.id = uuid.uuid4()
                tokens.append(obj)

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

    async def fake_send_email(recipient: str, link: str) -> bool:
        sent_links.append((recipient, link))
        return True

    monkeypatch.setattr(auth_service, "send_password_reset_email", fake_send_email)

    db = FakeResetDB()

    # 1. Unregistered email returns silently without creating token
    await auth_service.request_password_reset(
        db, email="unknown@surveysphere.local", ip_address="127.0.0.1"  # type: ignore[arg-type]
    )
    assert len(tokens) == 0
    assert len(sent_links) == 0

    # 2. Registered email creates hashed token and sends link
    await auth_service.request_password_reset(
        db, email="reset.qa@surveysphere.local", ip_address="127.0.0.1"  # type: ignore[arg-type]
    )
    assert len(tokens) == 1
    assert len(sent_links) == 1
    raw_token = sent_links[0][1].split("token=")[-1]
    assert tokens[0].token_hash == hash_token(raw_token)
    assert tokens[0].token_hash != raw_token

    # 3. Email delivery failure handled gracefully (no exception)
    async def failing_send_email(_recipient: str, _link: str) -> bool:
        return False

    monkeypatch.setattr(auth_service, "send_password_reset_email", failing_send_email)
    await auth_service.request_password_reset(
        db, email="reset.qa@surveysphere.local", ip_address="127.0.0.2"  # type: ignore[arg-type]
    )
    assert len(tokens) == 2

    # Reset real email_service failure path directly
    monkeypatch.setattr(email_service.settings, "SMTP_ENABLED", True)
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "127.0.0.1")

    async def raise_smtp(*_args, **_kwargs):
        raise OSError("SMTP unreachable")

    monkeypatch.setattr(email_service.aiosmtplib, "send", raise_smtp)
    assert await email_service.send_password_reset_email("x@example.com", "https://app/reset") is False

    # 4. Invalid token rejected
    with pytest.raises(HTTPException) as exc_invalid:
        await auth_service.reset_password_with_token(
            db, raw_token="invalid-token", new_password="NewPass!2026", ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_invalid.value.status_code == 400

    # 5. Expired token rejected
    expired_raw = "expired-raw-token"
    tokens.append(
        PasswordResetToken(
            id=uuid.uuid4(),
            user_id=user.id,
            token_hash=hash_token(expired_raw),
            expires_at=now - timedelta(minutes=5),
            used_at=None,
        )
    )
    with pytest.raises(HTTPException) as exc_expired:
        await auth_service.reset_password_with_token(
            db, raw_token=expired_raw, new_password="NewPass!2026", ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_expired.value.status_code == 400

    # 6. Valid token resets password, rejects old password, accepts new password
    valid_raw = "valid-latest-token"
    tokens.append(
        PasswordResetToken(
            id=uuid.uuid4(),
            user_id=user.id,
            token_hash=hash_token(valid_raw),
            expires_at=now + timedelta(minutes=20),
            used_at=None,
        )
    )
    await auth_service.reset_password_with_token(
        db, raw_token=valid_raw, new_password="NewPass!2026", ip_address="127.0.0.1"  # type: ignore[arg-type]
    )
    assert verify_password("OldPass!2026", user.password_hash) is False
    assert verify_password("NewPass!2026", user.password_hash) is True

    # 7. Reused token rejected
    with pytest.raises(HTTPException) as exc_reused:
        await auth_service.reset_password_with_token(
            db, raw_token=valid_raw, new_password="AnotherPass!2026", ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_reused.value.status_code == 400


async def test_public_registration_blocks_admin_supervisor_and_verifies_worker_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.models.auth import PasswordResetToken, RefreshToken, UserSession
    from app.models.rbac import Role
    from app.models.user import User
    from app.schemas.auth import RegisterRequest
    from app.services import auth_service

    worker_role = Role(id=uuid.uuid4(), name=ROLE_FIELD_WORKER)
    users_store: list[User] = []
    tokens_store: list[PasswordResetToken] = []
    sent_verifications: list[str] = []

    class FakeRegDB:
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
            if "FROM password_reset_tokens" in sql:
                for t in reversed(tokens_store):
                    if t.token_hash in vals:
                        return t
                return None
            return None

        async def execute(self, _stmt):
            return None

        def add(self, obj):
            if isinstance(obj, User):
                obj.id = uuid.uuid4()
                obj.role = worker_role
                users_store.append(obj)
            elif isinstance(obj, PasswordResetToken):
                obj.id = uuid.uuid4()
                tokens_store.append(obj)
            elif isinstance(obj, (UserSession, RefreshToken)):
                obj.id = uuid.uuid4()

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

    async def fake_send_verify(**kwargs):
        sent_verifications.append(kwargs["verification_link"])
        return True, None

    monkeypatch.setattr(auth_service, "send_registration_verification_email", fake_send_verify)
    db = FakeRegDB()

    # Admin & Supervisor public self-registration must be blocked
    with pytest.raises(HTTPException) as exc_admin:
        await auth_service.register_user(
            db,  # type: ignore[arg-type]
            payload=RegisterRequest(
                role="admin",
                full_name="Unauthorized Admin",
                email="fakeadmin@gmail.com",
                password="StrongPass!2026",
            ),
            ip_address="127.0.0.1",
        )
    assert exc_admin.value.status_code == 403

    with pytest.raises(HTTPException) as exc_sup:
        await auth_service.register_user(
            db,  # type: ignore[arg-type]
            payload=RegisterRequest(
                role="supervisor",
                full_name="Unauthorized Sup",
                email="fakesup@gmail.com",
                password="StrongPass!2026",
            ),
            ip_address="127.0.0.1",
        )
    assert exc_sup.value.status_code == 403

    # Field Worker registration creates active user immediately without requiring email verification
    res = await auth_service.register_user(
        db,  # type: ignore[arg-type]
        payload=RegisterRequest(
            role="field_worker",
            full_name="Real Worker",
            email="real.worker@gmail.com",
            phone="+919876543210",
            password="StrongPass!2026",
        ),
        ip_address="127.0.0.1",
    )
    assert res.role == ROLE_FIELD_WORKER
    assert res.requires_email_verification is False
    assert users_store[0].is_active is True

    # Newly registered Field Worker can log in immediately
    users_store[0].last_login_at = None
    users_store[0].created_at = datetime.now(timezone.utc)
    users_store[0].can_create_survey_drafts = False
    users_store[0].avatar_url = None
    immediate_login = await auth_service.authenticate_user(
        db,  # type: ignore[arg-type]
        email="real.worker@gmail.com",
        password="StrongPass!2026",
        remember_me=False,
        expected_role=ROLE_FIELD_WORKER,
        ip_address="127.0.0.1",
        user_agent="pytest",
    )
    assert immediate_login.user.email == "real.worker@gmail.com"
    assert immediate_login.user.role == ROLE_FIELD_WORKER
    assert immediate_login.access_token

    # Duplicate email rejected
    with pytest.raises(HTTPException) as exc_dup:
        await auth_service.register_user(
            db,  # type: ignore[arg-type]
            payload=RegisterRequest(
                role="field_worker",
                full_name="Dup Worker",
                email="REAL.WORKER@gmail.com",
                password="StrongPass!2026",
            ),
            ip_address="127.0.0.1",
        )
    assert exc_dup.value.status_code == 409

    # Verification token helper still validates invalid, expired, valid, and reused tokens
    with pytest.raises(HTTPException) as exc_invalid_tok:
        await auth_service.verify_email_token(
            db, raw_token="invalid-verification-token", ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_invalid_tok.value.status_code == 400

    expired_verify_raw = "expired-verify-token"
    tokens_store.append(
        PasswordResetToken(
            id=uuid.uuid4(),
            user_id=users_store[0].id,
            token_hash=hash_token(expired_verify_raw),
            expires_at=datetime.now(timezone.utc) - timedelta(minutes=10),
            used_at=None,
        )
    )
    with pytest.raises(HTTPException) as exc_expired_tok:
        await auth_service.verify_email_token(
            db, raw_token=expired_verify_raw, ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_expired_tok.value.status_code == 400

    valid_verify_raw = "valid-verify-token-123"
    tokens_store.append(
        PasswordResetToken(
            id=uuid.uuid4(),
            user_id=users_store[0].id,
            token_hash=hash_token(valid_verify_raw),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
            used_at=None,
        )
    )
    await auth_service.verify_email_token(
        db, raw_token=valid_verify_raw, ip_address="127.0.0.1"  # type: ignore[arg-type]
    )
    assert users_store[0].is_active is True

    with pytest.raises(HTTPException) as exc_reuse:
        await auth_service.verify_email_token(
            db, raw_token=valid_verify_raw, ip_address="127.0.0.1"  # type: ignore[arg-type]
        )
    assert exc_reuse.value.status_code == 400


def test_production_settings_reject_insecure_jwt_or_incomplete_smtp() -> None:
    """Production APP_ENV must fail fast if JWT keys are defaults/short or SMTP is misconfigured."""
    from app.core.config import Settings

    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="change-me-in-env-min-32-chars-access",
            JWT_REFRESH_SECRET_KEY="x" * 32,
        )

    with pytest.raises(ValueError, match="JWT_REFRESH_SECRET_KEY"):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="y" * 32,
            JWT_REFRESH_SECRET_KEY="short",
        )

    with pytest.raises(ValueError, match="SMTP_HOST"):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="a" * 32,
            JWT_REFRESH_SECRET_KEY="b" * 32,
            SMTP_ENABLED=True,
            SMTP_HOST="",
            EMAIL_FROM="",
        )

    with pytest.raises(ValueError, match="FRONTEND_URL"):
        Settings(
            _env_file=None,
            APP_ENV="production",
            FRONTEND_URL="http://localhost:5173",
            JWT_SECRET_KEY="a" * 32,
            JWT_REFRESH_SECRET_KEY="b" * 32,
        )

    valid = Settings(
        _env_file=None,
        APP_ENV="production",
        FRONTEND_URL="https://surveysphere-web.onrender.com",
        JWT_SECRET_KEY="a" * 32,
        JWT_REFRESH_SECRET_KEY="b" * 32,
        SMTP_ENABLED=True,
        SMTP_HOST="smtp.gmail.com",
        EMAIL_FROM="alerts@surveysphere.org",
    )
    assert valid.APP_ENV == "production"


def test_normalize_postgres_url_sanitizes_double_question_mark_for_psycopg() -> None:
    """Both asyncpg and psycopg URLs must strip stray leading '?'/'&' and dedupe query params."""
    from sqlalchemy.engine import make_url
    from app.core.config import normalize_postgres_url

    raw = "postgresql://user:pass@ep-host.neon.tech/surveysphere??sslmode=require&sslmode=require&channel_binding=require"
    sync_url = normalize_postgres_url(raw, "psycopg")
    async_url = normalize_postgres_url(raw, "asyncpg")
    assert sync_url == "postgresql+psycopg://user:pass@ep-host.neon.tech/surveysphere?sslmode=require&channel_binding=require"
    assert make_url(sync_url).query["sslmode"] == "require"
    assert async_url == "postgresql+asyncpg://user:pass@ep-host.neon.tech/surveysphere?ssl=require"

