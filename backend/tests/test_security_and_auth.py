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

