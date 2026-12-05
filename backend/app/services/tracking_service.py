from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, WebSocket, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.response import SurveyResponse
from app.models.survey import Survey, SurveyAssignment, SurveyLocation
from app.models.task import Task
from app.models.team import Team, TeamMember
from app.models.tracking import GeofenceEvent, LocationUpdate, TrackingSession
from app.models.user import User
from app.schemas.tracking import (
    DistrictGeoInfo,
    GeofenceEventOut,
    HeatmapPointOut,
    LocationHistoryPoint,
    LocationPingRequest,
    StateGeographyCatalog,
    SurveyAreaCreateRequest,
    SurveyAreaOut,
    SurveyAreaUpdateRequest,
    TrackingSessionOut,
)
from app.services.audit_service import record_audit_log
from app.services.task_service import haversine_km

PUNJAB_CATALOG = StateGeographyCatalog(
    state="Punjab",
    center_latitude=31.1471,
    center_longitude=75.3412,
    districts=[
        DistrictGeoInfo(
            name="Amritsar",
            latitude=31.6340,
            longitude=74.8723,
            constituencies=["Amritsar North", "Amritsar West", "Amritsar Central", "Ajnala", "Majitha"],
        ),
        DistrictGeoInfo(
            name="Ludhiana",
            latitude=30.9010,
            longitude=75.8573,
            constituencies=["Ludhiana North", "Ludhiana West", "Ludhiana East", "Khanna", "Jagraon"],
        ),
        DistrictGeoInfo(
            name="Jalandhar",
            latitude=31.3260,
            longitude=75.5762,
            constituencies=["Jalandhar North", "Jalandhar Central", "Jalandhar Cantt", "Nakodar", "Phillaur"],
        ),
        DistrictGeoInfo(
            name="Patiala",
            latitude=30.3398,
            longitude=76.3869,
            constituencies=["Patiala Urban", "Patiala Rural", "Nabha", "Rajpura", "Samana"],
        ),
        DistrictGeoInfo(
            name="SAS Nagar (Mohali)",
            latitude=30.7046,
            longitude=76.7179,
            constituencies=["SAS Nagar", "Kharar", "Dera Bassi"],
        ),
        DistrictGeoInfo(
            name="Bathinda",
            latitude=30.2110,
            longitude=74.9455,
            constituencies=["Bathinda Urban", "Bathinda Rural", "Rampura Phul", "Talwandi Sabo"],
        ),
        DistrictGeoInfo(
            name="Hoshiarpur",
            latitude=31.5143,
            longitude=75.9115,
            constituencies=["Hoshiarpur", "Dasuya", "Mukerian", "Garhshankar"],
        ),
        DistrictGeoInfo(
            name="Gurdaspur",
            latitude=32.0419,
            longitude=75.4053,
            constituencies=["Gurdaspur", "Batala", "Dina Nagar", "Qadian"],
        ),
        DistrictGeoInfo(
            name="Sangrur",
            latitude=30.2458,
            longitude=75.8421,
            constituencies=["Sangrur", "Sunam", "Dhuri", "Lehra"],
        ),
        DistrictGeoInfo(
            name="Ferozepur",
            latitude=30.9331,
            longitude=74.6225,
            constituencies=["Ferozepur Urban", "Ferozepur Rural", "Zira", "Guru Har Sahai"],
        ),
        DistrictGeoInfo(
            name="Moga",
            latitude=30.8230,
            longitude=75.1734,
            constituencies=["Moga", "Bagha Purana", "Nihal Singh Wala", "Dharamkot"],
        ),
        DistrictGeoInfo(
            name="Pathankot",
            latitude=32.2643,
            longitude=75.6421,
            constituencies=["Pathankot", "Sujanpur", "Bhoa"],
        ),
        DistrictGeoInfo(
            name="Tarn Taran",
            latitude=31.4519,
            longitude=74.9278,
            constituencies=["Tarn Taran", "Patti", "Khadoor Sahib"],
        ),
        DistrictGeoInfo(
            name="Rupnagar",
            latitude=30.9661,
            longitude=76.5231,
            constituencies=["Rupnagar", "Anandpur Sahib", "Chamkaur Sahib"],
        ),
        DistrictGeoInfo(
            name="Kapurthala",
            latitude=31.3801,
            longitude=75.3800,
            constituencies=["Kapurthala", "Phagwara", "Sultanpur Lodhi"],
        ),
        DistrictGeoInfo(
            name="Sri Muktsar Sahib",
            latitude=30.4762,
            longitude=74.5122,
            constituencies=["Muktsar", "Malout", "Giddarbaha"],
        ),
        DistrictGeoInfo(
            name="Faridkot",
            latitude=30.6774,
            longitude=74.7539,
            constituencies=["Faridkot", "Kotkapura", "Jaitu"],
        ),
        DistrictGeoInfo(
            name="Barnala",
            latitude=30.3819,
            longitude=75.5468,
            constituencies=["Barnala", "Bhadaur", "Mehal Kalan"],
        ),
        DistrictGeoInfo(
            name="Mansa",
            latitude=29.9885,
            longitude=75.4017,
            constituencies=["Mansa", "Budhlada", "Sardulgarh"],
        ),
        DistrictGeoInfo(
            name="Fazilka",
            latitude=30.4036,
            longitude=74.0280,
            constituencies=["Fazilka", "Abohar", "Jalalabad"],
        ),
        DistrictGeoInfo(
            name="Fatehgarh Sahib",
            latitude=30.6435,
            longitude=76.3970,
            constituencies=["Fatehgarh Sahib", "Amloh", "Bassi Pathana"],
        ),
        DistrictGeoInfo(
            name="SBS Nagar (Nawanshahr)",
            latitude=31.1256,
            longitude=76.1186,
            constituencies=["Nawanshahr", "Banga", "Balachaur"],
        ),
        DistrictGeoInfo(
            name="Malerkotla",
            latitude=30.5250,
            longitude=75.8790,
            constituencies=["Malerkotla", "Amargarh"],
        ),
    ],
)

GEOGRAPHY_CATALOG: list[StateGeographyCatalog] = [
    PUNJAB_CATALOG,
    StateGeographyCatalog(
        state="Chandigarh",
        center_latitude=30.7333,
        center_longitude=76.7794,
        districts=[
            DistrictGeoInfo(
                name="Chandigarh",
                latitude=30.7333,
                longitude=76.7794,
                constituencies=["Chandigarh Sector 1-30", "Chandigarh Industrial & Rural"],
            )
        ],
    ),
    StateGeographyCatalog(
        state="Haryana",
        center_latitude=29.0588,
        center_longitude=76.0856,
        districts=[
            DistrictGeoInfo(name="Ambala", latitude=30.3782, longitude=76.7767, constituencies=["Ambala City", "Ambala Cantt"]),
            DistrictGeoInfo(name="Panchkula", latitude=30.6942, longitude=76.8606, constituencies=["Panchkula", "Kalka"]),
            DistrictGeoInfo(name="Karnal", latitude=29.6857, longitude=76.9905, constituencies=["Karnal", "Gharaunda"]),
        ],
    ),
    StateGeographyCatalog(
        state="Himachal Pradesh",
        center_latitude=31.1048,
        center_longitude=77.1734,
        districts=[
            DistrictGeoInfo(name="Shimla", latitude=31.1048, longitude=77.1734, constituencies=["Shimla", "Shimla Rural"]),
            DistrictGeoInfo(name="Solan", latitude=30.9045, longitude=77.0967, constituencies=["Solan", "Baddi"]),
        ],
    ),
]


def get_geography_catalog() -> list[StateGeographyCatalog]:
    return GEOGRAPHY_CATALOG


class TrackingConnectionManager:
    """In-memory WebSocket connection registry for live tracking broadcasts."""

    def __init__(self) -> None:
        self.watchers: dict[uuid.UUID, tuple[uuid.UUID, WebSocket, str, set[uuid.UUID]]] = {}

    async def connect(
        self,
        conn_id: uuid.UUID,
        ws: WebSocket,
        role: str,
        scoped_worker_ids: set[uuid.UUID],
        subprotocol: str | None = None,
    ) -> uuid.UUID:
        if subprotocol:
            await ws.accept(subprotocol=subprotocol)
        else:
            await ws.accept()
        socket_key = uuid.uuid4()
        self.watchers[socket_key] = (conn_id, ws, role, scoped_worker_ids)
        return socket_key

    def disconnect(self, conn_or_socket_id: uuid.UUID) -> None:
        if conn_or_socket_id in self.watchers:
            self.watchers.pop(conn_or_socket_id, None)
            return
        to_drop = [k for k, (uid, _, _, _) in self.watchers.items() if uid == conn_or_socket_id]
        for k in to_drop:
            self.watchers.pop(k, None)

    async def broadcast_location(self, worker_id: uuid.UUID, payload: dict) -> None:
        stale: list[uuid.UUID] = []
        for skey, (uid, ws, role, scope) in self.watchers.items():
            if role == ROLE_ADMIN or worker_id in scope or worker_id == uid:
                try:
                    await ws.send_json(payload)
                except Exception:
                    stale.append(skey)
        for skey in stale:
            self.watchers.pop(skey, None)


tracking_ws_manager = TrackingConnectionManager()


def _point_in_geojson_polygon(lat: float, lng: float, boundary_geojson: dict) -> bool | None:
    geom = boundary_geojson.get("geometry", boundary_geojson) if isinstance(boundary_geojson, dict) else None
    if not isinstance(geom, dict):
        return None
    geometry_type = geom.get("type")
    coordinates = geom.get("coordinates")
    if geometry_type == "Polygon":
        polygons = [coordinates]
    elif geometry_type == "MultiPolygon":
        polygons = coordinates
    else:
        return None
    if not isinstance(polygons, list) or not polygons:
        return None

    def ring_contains(ring: object) -> bool | None:
        if not isinstance(ring, list) or len(ring) < 4:
            return None
        inside = False
        previous = ring[-1]
        for current in ring:
            if (
                not isinstance(current, (list, tuple))
                or not isinstance(previous, (list, tuple))
                or len(current) < 2
                or len(previous) < 2
            ):
                return None
            x1, y1 = current[0], current[1]
            x2, y2 = previous[0], previous[1]
            if not all(isinstance(value, (int, float)) for value in (x1, y1, x2, y2)):
                return None
            cross = (lng - x1) * (y2 - y1) - (lat - y1) * (x2 - x1)
            if abs(cross) < 1e-10 and min(x1, x2) <= lng <= max(x1, x2) and min(y1, y2) <= lat <= max(y1, y2):
                return True
            if ((y1 > lat) != (y2 > lat)) and lng < (x2 - x1) * (lat - y1) / ((y2 - y1) or 1e-12) + x1:
                inside = not inside
            previous = current
        return inside

    valid_polygon = False
    for polygon in polygons:
        if not isinstance(polygon, list) or not polygon:
            continue
        outer_result = ring_contains(polygon[0])
        if outer_result is None:
            continue
        valid_polygon = True
        if not outer_result:
            continue
        in_hole = any(ring_contains(hole) is True for hole in polygon[1:])
        if not in_hole:
            return True
    return False if valid_polygon else None


def classify_location_status(
    *,
    session_status: str,
    last_updated_at: datetime | None,
    has_coords: bool,
    now: datetime | None = None,
    task_status: str | None = None,
) -> str:
    if task_status in {"completed", "cancelled"} and session_status != "active":
        return "task_completed"
    if not has_coords or last_updated_at is None:
        return "unavailable"
    ref_now = now or datetime.now(timezone.utc)
    if session_status == "active":
        if ref_now - last_updated_at <= timedelta(seconds=90):
            return "live"
        return "stale"
    return "last_known"


async def stop_active_sessions_for_task(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    actor_id: uuid.UUID | None = None,
    task_status: str | None = None,
) -> int:
    """Automatically end active tracking sessions when assigned work is paused or ends."""
    active_sessions = list(
        (
            await db.scalars(
                select(TrackingSession).where(
                    TrackingSession.task_id == task_id,
                    TrackingSession.status == "active",
                )
            )
        ).all()
    )
    if not active_sessions:
        return 0
    now = datetime.now(timezone.utc)
    for sess in active_sessions:
        sess.status = "stopped"
        sess.ended_at = now
        await tracking_ws_manager.broadcast_location(
            sess.worker_id,
            {
                "type": "session_stopped",
                "session_id": str(sess.id),
                "worker_id": str(sess.worker_id),
                "task_id": str(task_id),
                "location_status": (
                    "task_completed"
                    if task_status in {"completed", "cancelled"}
                    else "last_known"
                ),
                "recorded_at": now.isoformat(),
            },
        )
    if actor_id:
        await record_audit_log(
            db,
            actor_id=actor_id,
            action="tracking.auto_stopped_task",
            resource_type="task",
            resource_id=str(task_id),
            metadata={"stopped_count": len(active_sessions)},
        )
    return len(active_sessions)


async def start_tracking_session(
    db: AsyncSession,
    *,
    worker: User,
    task_id: uuid.UUID,
    consent_given: bool,
    ip_address: str | None,
) -> TrackingSessionOut:
    if not consent_given:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit worker consent is required to start work location tracking",
        )

    linked_task = await db.scalar(select(Task).where(Task.id == task_id))
    if linked_task is None or linked_task.assigned_to_id != worker.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Task is not assigned to your account",
        )
    if linked_task.status in {"completed", "cancelled", "paused"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot start tracking on a paused, cancelled, or completed task",
        )

    now = datetime.now(timezone.utc)
    if linked_task.start_at and linked_task.start_at > now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tracking cannot start before the assigned task start time",
        )
    if linked_task.status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Start the assigned task before enabling location tracking",
        )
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
        location_status="unavailable",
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
    await tracking_ws_manager.broadcast_location(
        worker.id,
        {
            "type": "session_started",
            "session_id": str(session.id),
            "worker_id": str(worker.id),
            "worker_name": worker.full_name,
            "task_id": str(session.task_id) if session.task_id else None,
            "location_status": "unavailable",
            "recorded_at": now.isoformat(),
        },
    )
    return TrackingSessionOut(
        id=session.id,
        worker_id=worker.id,
        worker_name=worker.full_name,
        worker_email=worker.email,
        task_id=session.task_id,
        task_title=linked_task.title if linked_task else (session.task.title if session.task else None),
        task_status=linked_task.status if linked_task else (session.task.status if session.task else None),
        status=session.status,
        location_status="unavailable",
        consent_given=session.consent_given,
        consent_timestamp=session.consent_timestamp,
        started_at=session.started_at,
        ended_at=session.ended_at,
    )


async def update_location_permission_status(
    db: AsyncSession,
    *,
    session_id: uuid.UUID,
    worker: User,
    location_status: str,
    ip_address: str | None,
) -> None:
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
    session.location_status = location_status
    await record_audit_log(
        db,
        actor_id=worker.id,
        action=f"tracking.{location_status}",
        resource_type="tracking_session",
        resource_id=str(session.id),
        ip_address=ip_address,
    )
    await db.commit()
    await tracking_ws_manager.broadcast_location(
        worker.id,
        {
            "type": "location_status_update",
            "session_id": str(session.id),
            "worker_id": str(worker.id),
            "location_status": location_status,
            "recorded_at": datetime.now(timezone.utc).isoformat(),
        },
    )


async def pause_tracking_session(
    db: AsyncSession, *, session_id: uuid.UUID, worker: User, ip_address: str | None
) -> None:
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
    session.status = "paused"
    await record_audit_log(
        db,
        actor_id=worker.id,
        action="tracking.session_paused",
        resource_type="tracking_session",
        resource_id=str(session.id),
        ip_address=ip_address,
    )
    await db.commit()
    await tracking_ws_manager.broadcast_location(
        worker.id,
        {
            "type": "session_paused",
            "session_id": str(session.id),
            "worker_id": str(worker.id),
            "task_id": str(session.task_id),
            "recorded_at": datetime.now(timezone.utc).isoformat(),
        },
    )


async def resume_tracking_session(
    db: AsyncSession, *, session_id: uuid.UUID, worker: User, ip_address: str | None
) -> None:
    session = await db.scalar(
        select(TrackingSession).where(
            TrackingSession.id == session_id,
            TrackingSession.worker_id == worker.id,
            TrackingSession.status == "paused",
        )
    )
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Paused tracking session not found",
        )
    task = await db.scalar(select(Task).where(Task.id == session.task_id))
    if task is None or task.assigned_to_id != worker.id or task.status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The linked task is no longer active; tracking cannot resume",
        )
    session.status = "active"
    await record_audit_log(
        db,
        actor_id=worker.id,
        action="tracking.session_resumed",
        resource_type="tracking_session",
        resource_id=str(session.id),
        ip_address=ip_address,
    )
    await db.commit()
    await tracking_ws_manager.broadcast_location(
        worker.id,
        {
            "type": "session_resumed",
            "session_id": str(session.id),
            "worker_id": str(worker.id),
            "task_id": str(session.task_id),
            "recorded_at": datetime.now(timezone.utc).isoformat(),
        },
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

    if session.status in {"active", "paused"}:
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
        await tracking_ws_manager.broadcast_location(
            worker.id,
            {
                "type": "session_stopped",
                "session_id": str(session.id),
                "worker_id": str(worker.id),
                "task_id": str(session.task_id) if session.task_id else None,
                "location_status": "last_known",
                "recorded_at": session.ended_at.isoformat() if session.ended_at else datetime.now(timezone.utc).isoformat(),
            },
        )

    return TrackingSessionOut(
        id=session.id,
        worker_id=worker.id,
        worker_name=worker.full_name,
        worker_email=worker.email,
        task_id=session.task_id,
        task_title=session.task.title if session.task else None,
        task_status=session.task.status if session.task else None,
        status=session.status,
        location_status="last_known",
        consent_given=session.consent_given,
        consent_timestamp=session.consent_timestamp,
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
    recorded_at = payload.recorded_at or now
    if recorded_at.tzinfo is None:
        recorded_at = recorded_at.replace(tzinfo=timezone.utc)
    recorded_at = recorded_at.astimezone(timezone.utc)
    if recorded_at > now + timedelta(minutes=2) or now - recorded_at > timedelta(minutes=10):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Location sample timestamp is outside the accepted tracking window",
        )
    linked_task: Task | None = None
    if session.task_id:
        linked_task = await db.scalar(select(Task).where(Task.id == session.task_id))
        if linked_task and linked_task.status in {
            "paused",
            "submitted",
            "under_review",
            "completed",
            "cancelled",
        }:
            session.status = "stopped"
            session.ended_at = now
            await db.commit()
            await tracking_ws_manager.broadcast_location(
                worker.id,
                {
                    "type": "session_stopped",
                    "session_id": str(session.id),
                    "worker_id": str(worker.id),
                    "task_id": str(session.task_id),
                    "location_status": "task_completed",
                    "recorded_at": now.isoformat(),
                },
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Linked task is no longer active; tracking session terminated",
            )

    update_row = LocationUpdate(
        session_id=session.id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accuracy_meters=payload.accuracy_meters,
        speed_mps=payload.speed_mps,
        heading_deg=payload.heading_deg,
        received_at=now,
        recorded_at=recorded_at,
    )
    db.add(update_row)
    session.location_status = "live"

    outside_geofence = False
    if linked_task and linked_task.location_id:
        loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == linked_task.location_id))
        if loc and loc.is_active:
            accuracy_limit = getattr(loc, "accuracy_threshold_meters", 100) or 100
            dist_m = (
                haversine_km(
                    loc.latitude, loc.longitude, payload.latitude, payload.longitude
                )
                * 1000.0
            )
            prev_geo = await db.scalar(
                select(GeofenceEvent)
                .where(
                    GeofenceEvent.session_id == session.id,
                    GeofenceEvent.location_id == loc.id,
                )
                .order_by(GeofenceEvent.recorded_at.desc())
            )
            # Only evaluate strict boundary violations when GPS fix meets accuracy threshold
            if payload.accuracy_meters <= accuracy_limit:
                if loc.boundary_geojson:
                    polygon_result = _point_in_geojson_polygon(
                        payload.latitude, payload.longitude, loc.boundary_geojson
                    )
                    inside_zone = polygon_result is not False
                else:
                    inside_zone = (dist_m - payload.accuracy_meters) <= loc.radius_meters

                if not inside_zone:
                    outside_geofence = True
                    db.add(
                        GeofenceEvent(
                            session_id=session.id,
                            location_id=loc.id,
                            event_type="outside_area",
                            distance_meters=round(dist_m, 1),
                            recorded_at=recorded_at,
                        )
                    )
                elif prev_geo and prev_geo.event_type == "outside_area":
                    db.add(
                        GeofenceEvent(
                            session_id=session.id,
                            location_id=loc.id,
                            event_type="entered",
                            distance_meters=round(dist_m, 1),
                            recorded_at=recorded_at,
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
        "speed_mps": payload.speed_mps,
        "heading_deg": payload.heading_deg,
        "location_status": classify_location_status(
            session_status=session.status,
            last_updated_at=recorded_at,
            has_coords=True,
            now=now,
            task_status=linked_task.status if linked_task else None,
        ),
        "outside_geofence": outside_geofence,
        "recorded_at": recorded_at.isoformat(),
    }
    await tracking_ws_manager.broadcast_location(worker.id, broadcast_msg)
    return broadcast_msg


async def _scoped_worker_ids(
    db: AsyncSession, *, actor: User, team_id: uuid.UUID | None = None
) -> set[uuid.UUID] | None:
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        sup_team_ids = set(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        if team_id is not None:
            if team_id not in sup_team_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Team is outside your supervised scope",
                )
            target_teams = [team_id]
        else:
            target_teams = list(sup_team_ids)
        if not target_teams:
            return set()
        return set(
            (
                await db.scalars(
                    select(TeamMember.user_id).where(
                        TeamMember.team_id.in_(target_teams),
                        TeamMember.is_active.is_(True),
                    )
                )
            ).all()
        )
    if team_id:
        return set(
            (
                await db.scalars(
                    select(TeamMember.user_id).where(
                        TeamMember.team_id == team_id, TeamMember.is_active.is_(True)
                    )
                )
            ).all()
        )
    return None


async def get_live_sessions(
    db: AsyncSession,
    *,
    actor: User,
    team_id: uuid.UUID | None = None,
    district: str | None = None,
    area_id: uuid.UUID | None = None,
    survey_id: uuid.UUID | None = None,
    search: str | None = None,
    active_only: bool = False,
) -> list[TrackingSessionOut]:
    stmt = (
        select(TrackingSession)
        .options(
            selectinload(TrackingSession.worker),
            selectinload(TrackingSession.task).selectinload(Task.survey).selectinload(Survey.parent_survey),
            selectinload(TrackingSession.task).selectinload(Task.parent_campaign),
        )
        .order_by(TrackingSession.started_at.desc())
    )
    if active_only:
        stmt = stmt.where(TrackingSession.status == "active")

    scoped_workers = await _scoped_worker_ids(db, actor=actor, team_id=team_id)
    if scoped_workers is not None:
        if not scoped_workers:
            return []
        stmt = stmt.where(TrackingSession.worker_id.in_(scoped_workers))

    sessions = list((await db.scalars(stmt.limit(200))).all())
    seen_workers: set[uuid.UUID] = set()
    now = datetime.now(timezone.utc)
    results: list[TrackingSessionOut] = []

    for s in sessions:
        if not getattr(s, "consent_given", True):
            continue
        if s.worker_id in seen_workers:
            continue
        seen_workers.add(s.worker_id)

        worker_name = s.worker.full_name if s.worker else "Field Worker"
        if search and search.strip().lower() not in worker_name.lower():
            continue
        if survey_id and (
            s.task is None
            or (
                s.task.survey_id != survey_id
                and getattr(s.task, "parent_campaign_id", None) != survey_id
            )
        ):
            continue

        loc = None
        if s.task and s.task.location_id:
            loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == s.task.location_id))
        if area_id and (loc is None or loc.id != area_id):
            continue
        if district and (loc is None or (loc.district or "").lower() != district.strip().lower()):
            continue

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

        # Team name
        membership = await db.scalar(
            select(TeamMember).where(
                TeamMember.user_id == s.worker_id, TeamMember.is_active.is_(True)
            )
        )
        team_obj = (
            await db.scalar(select(Team).where(Team.id == membership.team_id))
            if membership
            else None
        )

        completed_surveys = int(
            (
                await db.scalar(
                    select(func.count(SurveyResponse.id)).where(
                        SurveyResponse.worker_id == s.worker_id,
                        SurveyResponse.status.in_(["submitted", "approved"]),
                    )
                )
            )
            or 0
        )
        active_tasks = int(
            (
                await db.scalar(
                    select(func.count(Task.id)).where(
                        Task.assigned_to_id == s.worker_id,
                        Task.status.in_(["assigned", "accepted", "in_progress", "paused"]),
                    )
                )
            )
            or 0
        )

        has_coords = latest_upd is not None
        task_status = s.task.status if s.task else None
        loc_status = (
            classify_location_status(
                session_status=s.status,
                last_updated_at=latest_upd.recorded_at,
                has_coords=has_coords,
                now=now,
                task_status=task_status,
            )
            if latest_upd
            else s.location_status
        )

        parent_campaign_obj = None
        if s.task:
            task_survey = getattr(s.task, "survey", None)
            parent_campaign_obj = getattr(s.task, "parent_campaign", None) or (
                getattr(task_survey, "parent_survey", None)
                if task_survey and getattr(task_survey, "parent_survey_id", None)
                else task_survey
            )

        results.append(
            TrackingSessionOut(
                id=s.id,
                worker_id=s.worker_id,
                worker_name=worker_name,
                worker_email=s.worker.email if s.worker else None,
                team_name=team_obj.name if team_obj else None,
                task_id=s.task_id,
                task_title=s.task.title if s.task else None,
                task_status=task_status,
                survey_id=s.task.survey_id if s.task else None,
                survey_title=s.task.survey.title if s.task and s.task.survey else None,
                parent_campaign_id=(
                    getattr(parent_campaign_obj, "id", s.task.survey_id if s.task else None)
                    if parent_campaign_obj
                    else None
                ),
                parent_campaign_title=parent_campaign_obj.title if parent_campaign_obj else None,
                area_name=(loc.area_name or loc.name) if loc else None,
                district=loc.district if loc else None,
                constituency=loc.constituency if loc else None,
                state=loc.state if loc else None,
                status=s.status,
                location_status=loc_status,  # type: ignore[arg-type]
                consent_given=s.consent_given,
                consent_timestamp=s.consent_timestamp,
                started_at=s.started_at,
                ended_at=s.ended_at,
                latest_latitude=latest_upd.latitude if latest_upd else None,
                latest_longitude=latest_upd.longitude if latest_upd else None,
                latest_accuracy_meters=latest_upd.accuracy_meters if latest_upd else None,
                latest_speed_mps=latest_upd.speed_mps if latest_upd else None,
                latest_heading_deg=latest_upd.heading_deg if latest_upd else None,
                last_updated_at=latest_upd.recorded_at if latest_upd else None,
                outside_geofence=bool(latest_geo and latest_geo.event_type == "outside_area"),
                completed_surveys_count=completed_surveys,
                active_tasks_count=active_tasks,
            )
        )
    return results


async def get_worker_location_history(
    db: AsyncSession, *, worker_id: uuid.UUID, actor: User
) -> list[LocationHistoryPoint]:
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        allowed = await _scoped_worker_ids(db, actor=actor)
        if allowed is not None and worker_id not in allowed:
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
            heading_deg=p.heading_deg,
            recorded_at=p.recorded_at,
        )
        for p in points
    ]


async def get_response_heatmap(
    db: AsyncSession, *, actor: User
) -> list[HeatmapPointOut]:
    stmt = (
        select(SurveyResponse)
        .where(
            SurveyResponse.status != "draft",
            SurveyResponse.gps_latitude.is_not(None),
            SurveyResponse.gps_longitude.is_not(None),
        )
        .order_by(SurveyResponse.created_at.desc())
        .limit(500)
    )
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        allowed_workers = await _scoped_worker_ids(db, actor=actor)
        if not allowed_workers:
            return []
        stmt = stmt.where(SurveyResponse.worker_id.in_(allowed_workers))

    rows = list((await db.scalars(stmt)).all())
    return [
        HeatmapPointOut(
            latitude=float(r.gps_latitude),
            longitude=float(r.gps_longitude),
            status=r.status,
            risk_level=r.risk_level,
        )
        for r in rows
        if r.gps_latitude is not None and r.gps_longitude is not None
    ]


async def list_geofence_events(
    db: AsyncSession, *, actor: User
) -> list[GeofenceEventOut]:
    stmt = select(GeofenceEvent).order_by(GeofenceEvent.recorded_at.desc()).limit(50)
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        allowed = await _scoped_worker_ids(db, actor=actor)
        if not allowed:
            return []
        s_ids = list(
            (await db.scalars(select(TrackingSession.id).where(TrackingSession.worker_id.in_(allowed)))).all()
        )
        if not s_ids:
            return []
        stmt = (
            select(GeofenceEvent)
            .where(GeofenceEvent.session_id.in_(s_ids))
            .order_by(GeofenceEvent.recorded_at.desc())
            .limit(50)
        )

    rows = list((await db.scalars(stmt)).all())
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


async def _serialize_area(db: AsyncSession, loc: SurveyLocation) -> SurveyAreaOut:
    survey = await db.scalar(select(Survey).where(Survey.id == loc.survey_id))
    tasks = list((await db.scalars(select(Task).where(Task.location_id == loc.id))).all())
    task_ids = [t.id for t in tasks]
    completed_tasks = sum(1 for t in tasks if t.status == "completed")
    submitted_responses = (
        int(
            (
                await db.scalar(
                    select(func.count(SurveyResponse.id)).where(
                        SurveyResponse.task_id.in_(task_ids),
                        SurveyResponse.status != "draft",
                    )
                )
            )
            or 0
        )
        if task_ids
        else 0
    )

    return SurveyAreaOut(
        id=loc.id,
        survey_id=loc.survey_id,
        survey_title=survey.title if survey else "Survey",
        name=loc.name,
        area_name=loc.area_name,
        state=loc.state,
        district=loc.district,
        constituency=loc.constituency,
        village=loc.village,
        ward=loc.ward,
        address=loc.address,
        latitude=loc.latitude,
        longitude=loc.longitude,
        radius_meters=loc.radius_meters,
        boundary_geojson=loc.boundary_geojson,
        accuracy_threshold_meters=loc.accuracy_threshold_meters,
        assigned_team_id=loc.assigned_team_id,
        assigned_team_name=loc.assigned_team.name if loc.assigned_team else None,
        assigned_worker_id=loc.assigned_worker_id,
        assigned_worker_name=loc.assigned_worker.full_name if loc.assigned_worker else None,
        is_active=loc.is_active,
        total_tasks=len(tasks),
        completed_tasks=completed_tasks,
        submitted_responses=submitted_responses,
    )


async def list_survey_areas(
    db: AsyncSession,
    *,
    actor: User,
    state: str | None = None,
    district: str | None = None,
) -> list[SurveyAreaOut]:
    stmt = select(SurveyLocation).order_by(SurveyLocation.state.asc(), SurveyLocation.district.asc())
    if state:
        stmt = stmt.where(SurveyLocation.state.ilike(state.strip()))
    if district:
        stmt = stmt.where(SurveyLocation.district.ilike(district.strip()))

    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        assigned_survey_ids = list(
            (
                await db.scalars(
                    select(SurveyAssignment.survey_id).where(
                        SurveyAssignment.supervisor_id == actor.id
                    )
                )
            ).all()
        )
        team_ids = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        if not assigned_survey_ids and not team_ids:
            return []
        from sqlalchemy import or_

        filters = []
        if assigned_survey_ids:
            filters.append(SurveyLocation.survey_id.in_(assigned_survey_ids))
        if team_ids:
            filters.append(SurveyLocation.assigned_team_id.in_(team_ids))
        stmt = stmt.where(or_(*filters))

    rows = list((await db.scalars(stmt)).all())
    return [await _serialize_area(db, r) for r in rows]


async def create_survey_area(
    db: AsyncSession,
    *,
    payload: SurveyAreaCreateRequest,
    actor: User,
    ip_address: str | None,
) -> SurveyAreaOut:
    survey = await db.scalar(
        select(Survey).where(Survey.id == payload.survey_id, Survey.deleted_at.is_(None))
    )
    if survey is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey not found")

    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        assigned = await db.scalar(
            select(SurveyAssignment).where(
                SurveyAssignment.survey_id == survey.id,
                SurveyAssignment.supervisor_id == actor.id,
            )
        )
        if assigned is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only manage zones for surveys assigned to you",
            )

    if payload.assigned_worker_id:
        worker = await db.scalar(
            select(User).where(User.id == payload.assigned_worker_id, User.deleted_at.is_(None))
        )
        if worker is None or not worker.role or worker.role.name != ROLE_FIELD_WORKER:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assigned worker must be an active Field Worker",
            )

    loc = SurveyLocation(
        survey_id=survey.id,
        name=payload.name.strip(),
        area_name=payload.area_name.strip() if payload.area_name else None,
        state=payload.state.strip(),
        district=payload.district.strip() if payload.district else None,
        constituency=payload.constituency.strip() if payload.constituency else None,
        village=payload.village.strip() if payload.village else None,
        ward=payload.ward.strip() if payload.ward else None,
        address=payload.address,
        latitude=payload.latitude,
        longitude=payload.longitude,
        radius_meters=payload.radius_meters,
        boundary_geojson=payload.boundary_geojson,
        accuracy_threshold_meters=payload.accuracy_threshold_meters,
        assigned_team_id=payload.assigned_team_id,
        assigned_worker_id=payload.assigned_worker_id,
        is_active=True,
    )
    db.add(loc)
    await db.flush()
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tracking.area_created",
        resource_type="survey_location",
        resource_id=str(loc.id),
        metadata={"district": loc.district, "state": loc.state},
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(loc)
    return await _serialize_area(db, loc)


async def update_survey_area(
    db: AsyncSession,
    *,
    area_id: uuid.UUID,
    payload: SurveyAreaUpdateRequest,
    actor: User,
    ip_address: str | None,
) -> SurveyAreaOut:
    loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == area_id))
    if loc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey area not found")

    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        assigned = await db.scalar(
            select(SurveyAssignment).where(
                SurveyAssignment.survey_id == loc.survey_id,
                SurveyAssignment.supervisor_id == actor.id,
            )
        )
        if assigned is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    for field in (
        "name",
        "area_name",
        "state",
        "district",
        "constituency",
        "village",
        "ward",
        "address",
        "latitude",
        "longitude",
        "radius_meters",
        "boundary_geojson",
        "accuracy_threshold_meters",
        "assigned_team_id",
        "assigned_worker_id",
        "is_active",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(loc, field, val.strip() if isinstance(val, str) else val)

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="tracking.area_updated",
        resource_type="survey_location",
        resource_id=str(loc.id),
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(loc)
    return await _serialize_area(db, loc)
