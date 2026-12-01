import uuid

from fastapi import APIRouter, Depends, Query, Request, WebSocket, WebSocketDisconnect
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal, get_db
from app.core.permissions import (
    ROLE_SUPERVISOR,
    require_field_worker,
    require_supervisor_or_admin,
)
from app.core.security import decode_access_token
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.tracking import (
    GeofenceEventOut,
    LocationHistoryPoint,
    LocationPingRequest,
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


@router.get("/live", response_model=list[TrackingSessionOut])
async def list_live(
    team_id: uuid.UUID | None = Query(default=None),
    active_only: bool = Query(default=False),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> list[TrackingSessionOut]:
    return await tracking_service.get_live_sessions(
        db, actor=actor, team_id=team_id, include_stopped=not active_only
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


@ws_router.websocket("/ws/tracking")
async def tracking_websocket(websocket: WebSocket, token: str = Query(...)) -> None:
    try:
        payload = decode_access_token(token)
        user_id = uuid.UUID(payload["sub"])
        role = payload.get("role", "")
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=4401)
        return

    scoped_workers: set[uuid.UUID] = set()
    if role == ROLE_SUPERVISOR:
        async with AsyncSessionLocal() as db:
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

    await tracking_service.tracking_ws_manager.connect(user_id, websocket, role, scoped_workers)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        tracking_service.tracking_ws_manager.disconnect(user_id)
