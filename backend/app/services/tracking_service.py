from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, WebSocket, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import ROLE_ADMIN, ROLE_SUPERVISOR
from app.models.survey import SurveyLocation
from app.models.task import Task
from app.models.team import Team, TeamMember
from app.models.tracking import GeofenceEvent, LocationUpdate, TrackingSession
from app.models.user import User
from app.schemas.tracking import (
    GeofenceEventOut,
    LocationHistoryPoint,
    LocationPingRequest,
    TrackingSessionOut,
)
from app.services.audit_service import record_audit_log
from app.services.task_service import haversine_km


class TrackingConnectionManager:
    """In-memory WebSocket connection registry for live tracking broadcasts."""

    def __init__(self) -> None:
        self.watchers: dict[uuid.UUID, tuple[WebSocket, str, set[uuid.UUID]]] = {}

    async def connect(
        self, conn_id: uuid.UUID, ws: WebSocket, role: str, scoped_worker_ids: set[uuid.UUID]
    ) -> None:
        await ws.accept()
        self.watchers[conn_id] = (ws, role, scoped_worker_ids)

    def disconnect(self, conn_id: uuid.UUID) -> None:
        self.watchers.pop(conn_id, None)

    async def broadcast_location(self, worker_id: uuid.UUID, payload: dict) -> None:
        stale: list[uuid.UUID] = []
        for cid, (ws, role, scope) in self.watchers.items():
            if role == ROLE_ADMIN or worker_id in scope or worker_id == cid:
                try:
                    await ws.send_json(payload)
                except Exception:
                    stale.append(cid)
        for cid in stale:
            self.watchers.pop(cid, None)


tracking_ws_manager = TrackingConnectionManager()


async def start_tracking_session(
    db: AsyncSession,
    *,
    worker: User,
    task_id: uuid.UUID | None,
    consent_given: bool,
    ip_address: str | None,
) -> TrackingSessionOut:
    if not consent_given:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit worker consent is required to start work location tracking",
        )

    now = datetime.now(timezone.utc)
    await db.execute(
        update(TrackingSession)
        .where(TrackingSession.worker_id == worker.id, TrackingSession.status == "active")
        .values(status="stopped", ended_at=now)
    )

    session = TrackingSession(
        worker_id=worker.id,
        task_id=task_id,
        consent_given=True,
        consent_timestamp=now,
        status="active",
        started_at=now,
    )
    db.add(session)
    await db.flush()
    await record_audit_log(
        db,
        actor_id=worker.id,
        action="tracking.session_started",
        resource_type="tracking_session",
        resource_id=str(session.id),
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(session)
    return TrackingSessionOut(
        id=session.id,
        worker_id=worker.id,
        worker_name=worker.full_name,
        task_id=session.task_id,
        task_title=session.task.title if session.task else None,
        status=session.status,
        consent_given=session.consent_given,
        started_at=session.started_at,
        ended_at=session.ended_at,
    )


async def stop_tracking_session(
    db: AsyncSession, *, session_id: uuid.UUID, worker: User, ip_address: str | None
) -> TrackingSessionOut:
    session = await db.scalar(
        select(TrackingSession).where(
            TrackingSession.id == session_id, TrackingSession.worker_id == worker.id
        )
    )
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tracking session not found")

    if session.status == "active":
        session.status = "stopped"
        session.ended_at = datetime.now(timezone.utc)
        await record_audit_log(
            db,
            actor_id=worker.id,
            action="tracking.session_stopped",
            resource_type="tracking_session",
            resource_id=str(session.id),
            ip_address=ip_address,
        )
        await db.commit()
        await db.refresh(session)

    return TrackingSessionOut(
        id=session.id,
        worker_id=worker.id,
        worker_name=worker.full_name,
        task_id=session.task_id,
        task_title=session.task.title if session.task else None,
        status=session.status,
        consent_given=session.consent_given,
        started_at=session.started_at,
        ended_at=session.ended_at,
    )


async def record_location_ping(
    db: AsyncSession,
    *,
    session_id: uuid.UUID,
    payload: LocationPingRequest,
    worker: User,
) -> dict:
    session = await db.scalar(
        select(TrackingSession).where(
            TrackingSession.id == session_id,
            TrackingSession.worker_id == worker.id,
            TrackingSession.status == "active",
        )
    )
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active tracking session not found",
        )

    now = datetime.now(timezone.utc)
    update_row = LocationUpdate(
        session_id=session.id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accuracy_meters=payload.accuracy_meters,
        speed_mps=payload.speed_mps,
        recorded_at=now,
    )
    db.add(update_row)

    outside_geofence = False
    if session.task_id:
        task = await db.scalar(select(Task).where(Task.id == session.task_id))
        if task and task.location_id:
            loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == task.location_id))
            if loc:
                dist_m = haversine_km(
                    loc.latitude, loc.longitude, payload.latitude, payload.longitude
                ) * 1000.0
                if dist_m > loc.radius_meters:
                    outside_geofence = True
                    db.add(
                        GeofenceEvent(
                            session_id=session.id,
                            location_id=loc.id,
                            event_type="outside_area",
                            distance_meters=round(dist_m, 1),
                            recorded_at=now,
                        )
                    )

    await db.commit()

    broadcast_msg = {
        "type": "location_update",
        "session_id": str(session.id),
        "worker_id": str(worker.id),
        "worker_name": worker.full_name,
        "task_id": str(session.task_id) if session.task_id else None,
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "accuracy_meters": payload.accuracy_meters,
        "outside_geofence": outside_geofence,
        "recorded_at": now.isoformat(),
    }
    await tracking_ws_manager.broadcast_location(worker.id, broadcast_msg)
    return broadcast_msg


async def get_live_sessions(
    db: AsyncSession,
    *,
    actor: User,
    team_id: uuid.UUID | None = None,
    include_stopped: bool = True,
) -> list[TrackingSessionOut]:
    stmt = select(TrackingSession).order_by(TrackingSession.started_at.desc())
    if not include_stopped:
        stmt = stmt.where(TrackingSession.status == "active")

    scoped_workers: set[uuid.UUID] | None = None
    if team_id:
        scoped_workers = set(
            (
                await db.scalars(
                    select(TeamMember.user_id).where(
                        TeamMember.team_id == team_id, TeamMember.is_active.is_(True)
                    )
                )
            ).all()
        )
    elif actor.role and actor.role.name == ROLE_SUPERVISOR:
        team_ids = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        if team_ids:
            scoped_workers = set(
                (
                    await db.scalars(
                        select(TeamMember.user_id).where(
                            TeamMember.team_id.in_(team_ids), TeamMember.is_active.is_(True)
                        )
                    )
                ).all()
            )
        else:
            scoped_workers = set()

    if scoped_workers is not None:
        if not scoped_workers:
            return []
        stmt = stmt.where(TrackingSession.worker_id.in_(scoped_workers))

    sessions = list((await db.scalars(stmt.limit(100))).all())
    # Deduplicate to latest session per worker
    seen_workers: set[uuid.UUID] = set()
    results: list[TrackingSessionOut] = []
    for s in sessions:
        if s.worker_id in seen_workers:
            continue
        seen_workers.add(s.worker_id)
        latest_upd = await db.scalar(
            select(LocationUpdate)
            .where(LocationUpdate.session_id == s.id)
            .order_by(LocationUpdate.recorded_at.desc())
        )
        latest_geo = await db.scalar(
            select(GeofenceEvent)
            .where(GeofenceEvent.session_id == s.id)
            .order_by(GeofenceEvent.recorded_at.desc())
        )
        results.append(
            TrackingSessionOut(
                id=s.id,
                worker_id=s.worker_id,
                worker_name=s.worker.full_name if s.worker else "Worker",
                task_id=s.task_id,
                task_title=s.task.title if s.task else None,
                status=s.status,
                consent_given=s.consent_given,
                started_at=s.started_at,
                ended_at=s.ended_at,
                latest_latitude=latest_upd.latitude if latest_upd else None,
                latest_longitude=latest_upd.longitude if latest_upd else None,
                latest_accuracy_meters=latest_upd.accuracy_meters if latest_upd else None,
                last_updated_at=latest_upd.recorded_at if latest_upd else s.started_at,
                outside_geofence=bool(latest_geo and latest_geo.event_type == "outside_area"),
            )
        )
    return results


async def get_worker_location_history(
    db: AsyncSession, *, worker_id: uuid.UUID, actor: User
) -> list[LocationHistoryPoint]:
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        team_ids = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        allowed = set(
            (
                await db.scalars(
                    select(TeamMember.user_id).where(
                        TeamMember.team_id.in_(team_ids), TeamMember.is_active.is_(True)
                    )
                )
            ).all()
        )
        if worker_id not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    session_ids = list(
        (await db.scalars(select(TrackingSession.id).where(TrackingSession.worker_id == worker_id))).all()
    )
    if not session_ids:
        return []

    points = list(
        (
            await db.scalars(
                select(LocationUpdate)
                .where(LocationUpdate.session_id.in_(session_ids))
                .order_by(LocationUpdate.recorded_at.desc())
                .limit(200)
            )
        ).all()
    )
    return [
        LocationHistoryPoint(
            latitude=p.latitude,
            longitude=p.longitude,
            accuracy_meters=p.accuracy_meters,
            speed_mps=p.speed_mps,
            recorded_at=p.recorded_at,
        )
        for p in points
    ]


async def list_geofence_events(
    db: AsyncSession, *, actor: User
) -> list[GeofenceEventOut]:
    rows = list(
        (await db.scalars(select(GeofenceEvent).order_by(GeofenceEvent.recorded_at.desc()).limit(50))).all()
    )
    return [
        GeofenceEventOut(
            id=r.id,
            session_id=r.session_id,
            location_id=r.location_id,
            event_type=r.event_type,
            distance_meters=r.distance_meters,
            recorded_at=r.recorded_at,
        )
        for r in rows
    ]
