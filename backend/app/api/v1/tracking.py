from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, Query, Request, WebSocket, WebSocketDisconnect
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal, get_db
from app.core.permissions import (
    ROLE_ADMIN,
    ROLE_SUPERVISOR,
    get_current_user,
    require_field_worker,
    require_supervisor_or_admin,
)
from app.core.security import decode_access_token
from app.models.auth import UserSession
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.tracking import (
    GeofenceEventOut,
    HeatmapPointOut,
    LocationHistoryPoint,
    LocationPingRequest,
    StateGeographyCatalog,
    SurveyAreaCreateRequest,
    SurveyAreaOut,
    SurveyAreaUpdateRequest,
    TrackingLocationStatusRequest,
    TrackingSessionOut,
    TrackingStartRequest,
)
from app.services import tracking_service

router = APIRouter(prefix="/tracking", tags=["Live Tracking"])
ws_router = APIRouter(tags=["WebSockets"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.get("/geography/catalog", response_model=list[StateGeographyCatalog])
async def geography_catalog(
    _: User = Depends(get_current_user),
) -> list[StateGeographyCatalog]:
    return tracking_service.get_geography_catalog()


@router.get("/areas", response_model=list[SurveyAreaOut])
async def list_areas(
    state: str | None = Query(default=None),
    district: str | None = Query(default=None),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[SurveyAreaOut]:
    return await tracking_service.list_survey_areas(
        db, actor=actor, state=state, district=district
    )


@router.post("/areas", response_model=SurveyAreaOut, status_code=201)
async def create_area(
    payload: SurveyAreaCreateRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyAreaOut:
    return await tracking_service.create_survey_area(
        db, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.patch("/areas/{area_id}", response_model=SurveyAreaOut)
async def update_area(
    area_id: uuid.UUID,
    payload: SurveyAreaUpdateRequest,
    request: Request,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyAreaOut:
    return await tracking_service.update_survey_area(
        db, area_id=area_id, payload=payload, actor=actor, ip_address=_client_ip(request)
    )


@router.post("/sessions/start", response_model=TrackingSessionOut)
async def start_session(
    payload: TrackingStartRequest,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> TrackingSessionOut:
    return await tracking_service.start_tracking_session(
        db,
        worker=worker,
        task_id=payload.task_id,
        consent_given=payload.consent_given,
        ip_address=_client_ip(request),
    )


@router.post("/sessions/{session_id}/stop", response_model=TrackingSessionOut)
async def stop_session(
    session_id: uuid.UUID,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> TrackingSessionOut:
    return await tracking_service.stop_tracking_session(
        db, session_id=session_id, worker=worker, ip_address=_client_ip(request)
    )


@router.post("/sessions/{session_id}/ping")
async def ping_location(
    session_id: uuid.UUID,
    payload: LocationPingRequest,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await tracking_service.record_location_ping(
        db, session_id=session_id, payload=payload, worker=worker
    )


@router.post("/sessions/{session_id}/location-status", status_code=204)
async def update_location_status(
    session_id: uuid.UUID,
    payload: TrackingLocationStatusRequest,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> None:
    await tracking_service.update_location_permission_status(
        db,
        session_id=session_id,
        worker=worker,
        location_status=payload.location_status,
        ip_address=_client_ip(request),
    )


@router.post("/sessions/{session_id}/pause", status_code=204)
async def pause_session(
    session_id: uuid.UUID,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> None:
    await tracking_service.pause_tracking_session(
        db, session_id=session_id, worker=worker, ip_address=_client_ip(request)
    )


@router.post("/sessions/{session_id}/resume", status_code=204)
async def resume_session(
    session_id: uuid.UUID,
    request: Request,
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> None:
    await tracking_service.resume_tracking_session(
        db, session_id=session_id, worker=worker, ip_address=_client_ip(request)
    )


@router.get("/live", response_model=list[TrackingSessionOut])
async def list_live(
    team_id: uuid.UUID | None = Query(default=None),
    district: str | None = Query(default=None),
    area_id: uuid.UUID | None = Query(default=None),
    survey_id: uuid.UUID | None = Query(default=None),
    search: str | None = Query(default=None),
    active_only: bool = Query(default=False),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[TrackingSessionOut]:
    return await tracking_service.get_live_sessions(
        db,
        actor=actor,
        team_id=team_id,
        district=district,
        area_id=area_id,
        survey_id=survey_id,
        search=search,
        active_only=active_only,
    )


@router.get("/workers/{worker_id}/history", response_model=list[LocationHistoryPoint])
async def worker_history(
    worker_id: uuid.UUID,
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[LocationHistoryPoint]:
    return await tracking_service.get_worker_location_history(
        db, worker_id=worker_id, actor=actor
    )


@router.get("/geofence-events", response_model=list[GeofenceEventOut])
async def geofence_events(
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[GeofenceEventOut]:
    return await tracking_service.list_geofence_events(db, actor=actor)


@router.get("/heatmap", response_model=list[HeatmapPointOut])
async def response_heatmap(
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[HeatmapPointOut]:
    return await tracking_service.get_response_heatmap(db, actor=actor)


def _extract_ws_credentials(
    websocket: WebSocket, query_token: str | None
) -> tuple[str | None, str | None]:
    """Extract JWT cleanly from Authorization header, Sec-WebSocket-Protocol, or query fallback."""
    auth_header = websocket.headers.get("authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip(), None

    proto_header = websocket.headers.get("sec-websocket-protocol")
    if proto_header:
        protocols = [p.strip() for p in proto_header.split(",") if p.strip()]
        selected = "surveysphere" if "surveysphere" in protocols else None
        for item in protocols:
            if item.lower().startswith("bearer."):
                return item[7:].strip(), selected

    if query_token:
        return query_token, None
    return None, None


@ws_router.websocket("/ws/tracking")
async def tracking_websocket(
    websocket: WebSocket, token: str | None = Query(default=None)
) -> None:
    raw_token, selected_subprotocol = _extract_ws_credentials(websocket, token)
    if not raw_token:
        await websocket.close(code=4401)
        return

    try:
        payload = decode_access_token(raw_token)
        user_id = uuid.UUID(payload["sub"])
        session_id = uuid.UUID(payload["sid"])
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=4401)
        return

    now = datetime.now(timezone.utc)
    scoped_workers: set[uuid.UUID] = set()
    async with AsyncSessionLocal() as db:
        session_row = await db.scalar(
            select(UserSession).where(
                UserSession.id == session_id,
                UserSession.user_id == user_id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
        )
        if session_row is None:
            await websocket.close(code=4401)
            return

        user = await db.scalar(
            select(User).where(
                User.id == user_id,
                User.deleted_at.is_(None),
            )
        )
        if user is None or not user.is_active:
            await websocket.close(code=4401)
            return

        role = user.role.name if user.role else ""
        if role not in {ROLE_ADMIN, ROLE_SUPERVISOR}:
            await websocket.close(code=4403)
            return

        if role == ROLE_SUPERVISOR:
            team_ids = list(
                (await db.scalars(select(Team.id).where(Team.supervisor_id == user_id))).all()
            )
            if team_ids:
                scoped_workers = set(
                    (
                        await db.scalars(
                            select(TeamMember.user_id).where(
                                TeamMember.team_id.in_(team_ids),
                                TeamMember.is_active.is_(True),
                            )
                        )
                    ).all()
                )

    socket_key = await tracking_service.tracking_ws_manager.connect(
        user_id, websocket, role, scoped_workers, subprotocol=selected_subprotocol
    )
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        tracking_service.tracking_ws_manager.disconnect(socket_key)
