from datetime import datetime
import uuid

from pydantic import BaseModel, Field


class TrackingStartRequest(BaseModel):
    task_id: uuid.UUID | None = None
    consent_given: bool


class LocationPingRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_meters: float = Field(default=0.0, ge=0)
    speed_mps: float | None = Field(default=None, ge=0)


class TrackingSessionOut(BaseModel):
    id: uuid.UUID
    worker_id: uuid.UUID
    worker_name: str
    task_id: uuid.UUID | None
    task_title: str | None = None
    status: str
    consent_given: bool
    started_at: datetime
    ended_at: datetime | None
    latest_latitude: float | None = None
    latest_longitude: float | None = None
    latest_accuracy_meters: float | None = None
    last_updated_at: datetime | None = None
    outside_geofence: bool = False


class LocationHistoryPoint(BaseModel):
    latitude: float
    longitude: float
    accuracy_meters: float
    speed_mps: float | None
    recorded_at: datetime


class GeofenceEventOut(BaseModel):
    id: uuid.UUID
    session_id: uuid.UUID
    location_id: uuid.UUID
    event_type: str
    distance_meters: float
    recorded_at: datetime
