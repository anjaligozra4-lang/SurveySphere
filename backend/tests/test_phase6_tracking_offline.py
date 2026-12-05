from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
import uuid

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
from app.schemas.tracking import LocationPingRequest, _validate_boundary_geojson
from app.services.tracking_service import (
    _point_in_geojson_polygon,
    _scoped_worker_ids,
    classify_location_status,
    pause_tracking_session,
    record_location_ping,
    resume_tracking_session,
)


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
        # Worker cannot view live map endpoints or areas
        assert client.get("/api/v1/tracking/live").status_code == 403
        assert client.get("/api/v1/tracking/areas").status_code == 403
        # Starting tracking without consent must fail 400
        res = client.post(
            "/api/v1/tracking/sessions/start",
            json={"task_id": str(uuid.uuid4()), "consent_given": False},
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


def test_classify_location_status_never_fabricates() -> None:
    now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    assert (
        classify_location_status(
            session_status="active",
            last_updated_at=now - timedelta(minutes=1),
            has_coords=True,
            now=now,
        )
        == "live"
    )
    assert (
        classify_location_status(
            session_status="active",
            last_updated_at=now - timedelta(minutes=10),
            has_coords=True,
            now=now,
        )
        == "stale"
    )
    assert (
        classify_location_status(
            session_status="stopped",
            last_updated_at=now - timedelta(minutes=2),
            has_coords=True,
            now=now,
        )
        == "last_known"
    )
    assert (
        classify_location_status(
            session_status="active",
            last_updated_at=None,
            has_coords=False,
            now=now,
        )
        == "unavailable"
    )


def test_geography_catalog_returns_punjab_and_requires_auth() -> None:
    client = TestClient(app)
    assert client.get("/api/v1/tracking/geography/catalog").status_code == 401

    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        full_name="Admin",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    try:
        res = client.get("/api/v1/tracking/geography/catalog")
        assert res.status_code == 200
        states = res.json()
        punjab = next((s for s in states if s["state"] == "Punjab"), None)
        assert punjab is not None
        district_names = {d["name"] for d in punjab["districts"]}
        assert {"Ludhiana", "Amritsar", "Patiala", "Jalandhar"}.issubset(district_names)
        assert len(punjab["districts"]) >= 23
    finally:
        app.dependency_overrides.clear()


def test_create_survey_area_rbac_and_validation() -> None:
    client = TestClient(app)
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        full_name="Worker",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )
    payload = {
        "survey_id": str(uuid.uuid4()),
        "name": "Ludhiana Ward 4 Zone",
        "state": "Punjab",
        "district": "Ludhiana",
        "latitude": 30.901,
        "longitude": 75.8573,
        "radius_meters": 500,
    }
    app.dependency_overrides[get_current_user] = lambda: worker
    try:
        assert client.post("/api/v1/tracking/areas", json=payload).status_code == 403
    finally:
        app.dependency_overrides.clear()

    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        full_name="Admin",
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    try:
        bad_coords = {**payload, "latitude": 120.0}
        assert client.post("/api/v1/tracking/areas", json=bad_coords).status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_polygon_geofence_point_in_polygon() -> None:
    poly = {
        "type": "Polygon",
        "coordinates": [
            [
                [75.80, 30.88],
                [75.90, 30.88],
                [75.90, 30.94],
                [75.80, 30.94],
                [75.80, 30.88],
            ]
        ],
    }
    assert _point_in_geojson_polygon(30.90, 75.85, poly) is True
    assert _point_in_geojson_polygon(30.99, 75.85, poly) is False


def test_survey_area_boundary_requires_closed_valid_geojson_polygon() -> None:
    polygon = {
        "type": "Polygon",
        "coordinates": [[[75.8, 30.9], [75.9, 30.9], [75.9, 31.0], [75.8, 30.9]]],
    }
    assert _validate_boundary_geojson(polygon) == polygon
    with pytest.raises(ValueError, match="closed"):
        _validate_boundary_geojson(
            {"type": "Polygon", "coordinates": [[[75.8, 30.9], [75.9, 30.9], [75.9, 31.0], [75.8, 31.1]]]}
        )
    with pytest.raises(ValueError, match="coordinates"):
        _validate_boundary_geojson(
            {"type": "Polygon", "coordinates": [[[200, 30.9], [75.9, 30.9], [75.9, 31.0], [200, 30.9]]]}
        )


@pytest.mark.asyncio
async def test_tracking_session_can_be_paused_and_resumed_with_audit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.services import tracking_service

    worker_id = uuid.uuid4()
    session = SimpleNamespace(
        id=uuid.uuid4(), worker_id=worker_id, task_id=uuid.uuid4(), status="active"
    )
    task = SimpleNamespace(
        id=session.task_id, assigned_to_id=worker_id, status="in_progress"
    )
    broadcasts: list[dict] = []
    audits: list[str] = []

    async def fake_audit(_db, *, action, **_kwargs):
        audits.append(action)

    async def fake_broadcast(_worker_id, payload):
        broadcasts.append(payload)

    class FakeSessionDB:
        async def scalar(self, stmt):
            return task if "from tasks" in str(stmt).lower() else session

        async def commit(self):
            return None

    monkeypatch.setattr(tracking_service, "record_audit_log", fake_audit)
    monkeypatch.setattr(
        tracking_service.tracking_ws_manager, "broadcast_location", fake_broadcast
    )
    db = FakeSessionDB()
    worker = SimpleNamespace(id=worker_id)

    await pause_tracking_session(
        db, session_id=session.id, worker=worker, ip_address=None  # type: ignore[arg-type]
    )
    assert session.status == "paused"
    await resume_tracking_session(
        db, session_id=session.id, worker=worker, ip_address=None  # type: ignore[arg-type]
    )

    assert session.status == "active"
    assert audits == ["tracking.session_paused", "tracking.session_resumed"]
    assert [event["type"] for event in broadcasts] == ["session_paused", "session_resumed"]


async def test_supervisor_cannot_query_unrelated_team_on_live_tracking() -> None:
    sup = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
    )
    own_team = uuid.uuid4()
    unrelated_team = uuid.uuid4()
    db = AsyncMock()
    db.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: [own_team]))

    with pytest.raises(HTTPException) as exc:
        await _scoped_worker_ids(db, actor=sup, team_id=unrelated_team)  # type: ignore[arg-type]
    assert exc.value.status_code == 403


async def test_record_location_ping_stops_completed_task_and_respects_accuracy() -> None:
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Worker One",
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
    )
    task_id = uuid.uuid4()
    session_id = uuid.uuid4()
    completed_session = SimpleNamespace(
        id=session_id,
        worker_id=worker.id,
        task_id=task_id,
        status="active",
        ended_at=None,
    )
    completed_task = SimpleNamespace(id=task_id, status="completed", location_id=None)

    db = AsyncMock()
    db.scalar = AsyncMock(side_effect=[completed_session, completed_task])
    with pytest.raises(HTTPException) as exc:
        await record_location_ping(
            db,
            session_id=session_id,
            payload=LocationPingRequest(latitude=30.9, longitude=75.85, accuracy_meters=12.0),
            worker=worker,  # type: ignore[arg-type]
        )
    assert exc.value.status_code == 403
    assert completed_session.status == "stopped"

    # Low accuracy coordinate outside radius should NOT raise an outside_area geofence penalty
    active_session = SimpleNamespace(
        id=uuid.uuid4(),
        worker_id=worker.id,
        task_id=task_id,
        status="active",
    )
    loc_id = uuid.uuid4()
    active_task = SimpleNamespace(id=task_id, status="in_progress", location_id=loc_id)
    area = SimpleNamespace(
        id=loc_id,
        latitude=30.901,
        longitude=75.857,
        radius_meters=200,
        boundary_geojson=None,
        accuracy_threshold_meters=100,
        is_active=True,
    )
    added: list[object] = []
    db2 = AsyncMock()
    db2.add = lambda obj: added.append(obj)
    db2.scalar = AsyncMock(side_effect=[active_session, active_task, area, None])
    res = await record_location_ping(
        db2,
        session_id=active_session.id,
        payload=LocationPingRequest(
            latitude=31.05,
            longitude=75.95,
            accuracy_meters=450.0,
            heading_deg=90.0,
        ),
        worker=worker,  # type: ignore[arg-type]
    )
    assert res["outside_geofence"] is False
    assert res["heading_deg"] == 90.0


async def test_websocket_credential_extraction_and_security_gates(monkeypatch: pytest.MonkeyPatch) -> None:
    from starlette.websockets import WebSocketDisconnect
    from app.api.v1 import tracking as tracking_api
    from app.core.security import create_access_token

    # Subprotocol credential extraction preserves URL privacy
    ws_proto = SimpleNamespace(
        headers={"sec-websocket-protocol": "surveysphere, bearer.header_jwt_value"}
    )
    tok, sub = tracking_api._extract_ws_credentials(ws_proto, None)  # type: ignore[arg-type]
    assert tok == "header_jwt_value"
    assert sub == "surveysphere"

    # Rejects missing token with 4401
    closed_codes: list[int] = []

    class FakeWS:
        def __init__(self, headers: dict[str, str] | None = None) -> None:
            self.headers = headers or {}
            self.accepted_subprotocol: str | None = None

        async def close(self, code: int = 1000) -> None:
            closed_codes.append(code)

        async def accept(self, subprotocol: str | None = None) -> None:
            self.accepted_subprotocol = subprotocol

        async def receive_text(self) -> str:
            raise WebSocketDisconnect()

    await tracking_api.tracking_websocket(FakeWS(), token=None)  # type: ignore[arg-type]
    assert closed_codes == [4401]

    # Rejects field_worker role with 4403
    uid = uuid.uuid4()
    sid = uuid.uuid4()
    worker_token = create_access_token(user_id=uid, role_name=ROLE_FIELD_WORKER, session_id=sid)

    class FakeDBCtx:
        def __init__(self, scalars_seq: list[object]) -> None:
            self._seq = iter(scalars_seq)

        async def __aenter__(self) -> object:
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        async def scalar(self, *_args: object, **_kwargs: object) -> object:
            return next(self._seq, None)

    active_session = SimpleNamespace(id=sid, user_id=uid, revoked_at=None)
    worker_user = SimpleNamespace(id=uid, is_active=True, role=SimpleNamespace(name=ROLE_FIELD_WORKER))
    monkeypatch.setattr(tracking_api, "AsyncSessionLocal", lambda: FakeDBCtx([active_session, worker_user]))

    closed_codes.clear()
    await tracking_api.tracking_websocket(
        FakeWS({"sec-websocket-protocol": f"surveysphere, bearer.{worker_token}"}),
        token=None,
    )  # type: ignore[arg-type]
    assert closed_codes == [4403]

    # Revoked / missing session closes with 4401
    monkeypatch.setattr(tracking_api, "AsyncSessionLocal", lambda: FakeDBCtx([None]))
    closed_codes.clear()
    await tracking_api.tracking_websocket(FakeWS(), token=worker_token)  # type: ignore[arg-type]
    assert closed_codes == [4401]

    # Valid active Admin connects with Sec-WebSocket-Protocol
    admin_token = create_access_token(user_id=uid, role_name=ROLE_ADMIN, session_id=sid)
    admin_user = SimpleNamespace(id=uid, is_active=True, role=SimpleNamespace(name=ROLE_ADMIN))
    monkeypatch.setattr(tracking_api, "AsyncSessionLocal", lambda: FakeDBCtx([active_session, admin_user]))
    ws_admin = FakeWS({"sec-websocket-protocol": f"surveysphere, bearer.{admin_token}"})
    closed_codes.clear()
    await tracking_api.tracking_websocket(ws_admin, token=None)  # type: ignore[arg-type]
    assert closed_codes == []
    assert ws_admin.accepted_subprotocol == "surveysphere"


async def test_live_sessions_campaign_filter_and_fields() -> None:
    from datetime import datetime, timezone
    from app.services.tracking_service import get_live_sessions

    admin = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
    )
    survey_a = uuid.uuid4()
    survey_b = uuid.uuid4()
    w1_id = uuid.uuid4()
    w2_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    s1 = SimpleNamespace(
        id=uuid.uuid4(),
        worker_id=w1_id,
        worker=SimpleNamespace(full_name="Worker Alpha", email="alpha@surveysphere.local"),
        task_id=uuid.uuid4(),
        task=SimpleNamespace(
            title="Task A",
            status="in_progress",
            survey_id=survey_a,
            survey=SimpleNamespace(title="Campaign A"),
            location_id=None,
        ),
        status="active",
        consent_given=True,
        consent_timestamp=now,
        started_at=now,
        ended_at=None,
    )
    s2 = SimpleNamespace(
        id=uuid.uuid4(),
        worker_id=w2_id,
        worker=SimpleNamespace(full_name="Worker Beta", email="beta@surveysphere.local"),
        task_id=uuid.uuid4(),
        task=SimpleNamespace(
            title="Task B",
            status="in_progress",
            survey_id=survey_b,
            survey=SimpleNamespace(title="Campaign B"),
            location_id=None,
        ),
        status="active",
        consent_given=True,
        consent_timestamp=now,
        started_at=now,
        ended_at=None,
    )
    upd = SimpleNamespace(
        latitude=30.9,
        longitude=75.85,
        accuracy_meters=14.0,
        speed_mps=1.2,
        heading_deg=90.0,
        recorded_at=now,
    )

    class FakeLiveDB:
        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [s1, s2])

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM location_updates" in sql:
                return upd
            if "count(survey_responses.id)" in sql:
                return 3
            if "count(tasks.id)" in sql:
                return 1
            return None

    res = await get_live_sessions(FakeLiveDB(), actor=admin, survey_id=survey_a)  # type: ignore[arg-type]
    assert len(res) == 1
    assert res[0].worker_name == "Worker Alpha"
    assert res[0].survey_id == survey_a
    assert res[0].survey_title == "Campaign A"
    assert res[0].completed_surveys_count == 3


async def test_live_sessions_excludes_unconsented_and_includes_constituency_and_campaign() -> None:
    from datetime import datetime, timezone
    from app.services.tracking_service import get_live_sessions

    admin = SimpleNamespace(
        id=uuid.uuid4(),
        role=SimpleNamespace(name=ROLE_ADMIN),
        is_active=True,
    )
    parent_campaign_id = uuid.uuid4()
    child_survey_id = uuid.uuid4()
    loc_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    consented = SimpleNamespace(
        id=uuid.uuid4(),
        worker_id=uuid.uuid4(),
        worker=SimpleNamespace(full_name="Consented Worker", email="consented@surveysphere.local"),
        task_id=uuid.uuid4(),
        task=SimpleNamespace(
            title="Ward 5 Household Survey",
            status="in_progress",
            survey_id=child_survey_id,
            parent_campaign_id=parent_campaign_id,
            parent_campaign=SimpleNamespace(id=parent_campaign_id, title="Punjab Main Campaign"),
            survey=SimpleNamespace(id=child_survey_id, title="Household Questionnaire", parent_survey_id=parent_campaign_id),
            location_id=loc_id,
        ),
        status="active",
        consent_given=True,
        consent_timestamp=now,
        started_at=now,
        ended_at=None,
    )
    unconsented = SimpleNamespace(
        id=uuid.uuid4(),
        worker_id=uuid.uuid4(),
        worker=SimpleNamespace(full_name="Unconsented Worker", email="unconsented@surveysphere.local"),
        task_id=None,
        task=None,
        status="active",
        consent_given=False,
        consent_timestamp=None,
        started_at=now,
        ended_at=None,
    )
    upd = SimpleNamespace(
        latitude=30.901,
        longitude=75.857,
        accuracy_meters=12.0,
        speed_mps=1.5,
        heading_deg=45.0,
        recorded_at=now,
    )
    loc = SimpleNamespace(
        id=loc_id,
        name="Ward 5 Zone",
        area_name="Ward 5",
        district="Ludhiana",
        constituency="Ludhiana West",
        state="Punjab",
    )

    class FakeLiveDB:
        async def scalars(self, _stmt):
            return SimpleNamespace(all=lambda: [consented, unconsented])

        async def scalar(self, stmt):
            sql = str(stmt)
            if "FROM survey_locations" in sql:
                return loc
            if "FROM location_updates" in sql:
                return upd
            if "count(survey_responses.id)" in sql:
                return 2
            if "count(tasks.id)" in sql:
                return 1
            return None

    res = await get_live_sessions(FakeLiveDB(), actor=admin)  # type: ignore[arg-type]
    assert len(res) == 1
    assert res[0].worker_name == "Consented Worker"
    assert res[0].parent_campaign_id == parent_campaign_id
    assert res[0].parent_campaign_title == "Punjab Main Campaign"
    assert res[0].district == "Ludhiana"
    assert res[0].constituency == "Ludhiana West"


@pytest.mark.asyncio
async def test_tracking_session_start_to_first_ping_broadcast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify start_tracking_session emits session_started(unavailable) and first ping emits location_update(live)."""
    from app.schemas.tracking import LocationPingRequest
    from app.services import tracking_service

    worker_id = uuid.uuid4()
    session_id = uuid.uuid4()
    task_id = uuid.uuid4()
    task = SimpleNamespace(
        id=task_id,
        assigned_to_id=worker_id,
        status="in_progress",
        start_at=None,
        title="Field Survey",
        location_id=None,
    )
    worker = SimpleNamespace(
        id=worker_id,
        full_name="Field Worker One",
        email="worker1@gmail.com",
        role=SimpleNamespace(name="field_worker"),
    )
    broadcasts: list[dict] = []

    async def fake_broadcast(_wid, payload):
        broadcasts.append(payload)

    monkeypatch.setattr(tracking_service.tracking_ws_manager, "broadcast_location", fake_broadcast)

    stored_session = {"row": None}

    class FakeTrackDB:
        def add(self, obj):
            if hasattr(obj, "consent_given"):
                obj.id = session_id
                obj.worker_id = worker_id
                obj.task_id = task_id
                obj.task = None
                stored_session["row"] = obj

        async def execute(self, _stmt):
            return None

        async def flush(self):
            return None

        async def commit(self):
            return None

        async def refresh(self, _obj):
            return None

        async def scalar(self, _stmt):
            if "from tasks" in str(_stmt).lower():
                return task
            return stored_session["row"]

    db = FakeTrackDB()
    started = await tracking_service.start_tracking_session(
        db,  # type: ignore[arg-type]
        worker=worker,  # type: ignore[arg-type]
        task_id=task_id,
        consent_given=True,
        ip_address="127.0.0.1",
    )
    assert started.status == "active"
    assert started.location_status == "unavailable"
    assert broadcasts[0]["type"] == "session_started"
    assert broadcasts[0]["location_status"] == "unavailable"

    ping_res = await tracking_service.record_location_ping(
        db,  # type: ignore[arg-type]
        session_id=session_id,
        payload=LocationPingRequest(
            latitude=30.901,
            longitude=75.857,
            accuracy_meters=14.0,
            speed_mps=1.2,
            heading_deg=90.0,
        ),
        worker=worker,  # type: ignore[arg-type]
    )
    assert ping_res["type"] == "location_update"
    assert ping_res["location_status"] == "live"
    assert broadcasts[1]["type"] == "location_update"
    assert broadcasts[1]["latitude"] == 30.901
    assert broadcasts[1]["longitude"] == 75.857
