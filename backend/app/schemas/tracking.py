from datetime import datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, Field

LocationStatusLiteral = Literal[
    "live", "stale", "last_known", "unavailable", "task_completed"
]


class TrackingStartRequest(BaseModel):
    task_id: uuid.UUID | None = None
    consent_given: bool


class LocationPingRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_meters: float = Field(default=0.0, ge=0)
    speed_mps: float | None = Field(default=None, ge=0)
    heading_deg: float | None = Field(default=None, ge=0, le=360)


class TrackingSessionOut(BaseModel):
    id: uuid.UUID
    worker_id: uuid.UUID
    worker_name: str
    worker_email: str | None = None
    team_name: str | None = None
    task_id: uuid.UUID | None
    task_title: str | None = None
    task_status: str | None = None
    survey_id: uuid.UUID | None = None
    survey_title: str | None = None
    parent_campaign_id: uuid.UUID | None = None
    parent_campaign_title: str | None = None
    area_name: str | None = None
    district: str | None = None
    constituency: str | None = None
    state: str | None = None
    status: str
    location_status: LocationStatusLiteral = "unavailable"
    consent_given: bool
    consent_timestamp: datetime | None = None
    started_at: datetime
    ended_at: datetime | None
    latest_latitude: float | None = None
    latest_longitude: float | None = None
    latest_accuracy_meters: float | None = None
    latest_speed_mps: float | None = None
    latest_heading_deg: float | None = None
    last_updated_at: datetime | None = None
    outside_geofence: bool = False
    completed_surveys_count: int = 0
    active_tasks_count: int = 0


class LocationHistoryPoint(BaseModel):
    latitude: float
    longitude: float
    accuracy_meters: float
    speed_mps: float | None
    heading_deg: float | None = None
    recorded_at: datetime


class GeofenceEventOut(BaseModel):
    id: uuid.UUID
    session_id: uuid.UUID
    location_id: uuid.UUID
    event_type: str
    distance_meters: float
    recorded_at: datetime


class DistrictGeoInfo(BaseModel):
    name: str
    latitude: float
    longitude: float
    constituencies: list[str] = Field(default_factory=list)


class StateGeographyCatalog(BaseModel):
    state: str
    center_latitude: float
    center_longitude: float
    districts: list[DistrictGeoInfo]


class SurveyAreaCreateRequest(BaseModel):
    survey_id: uuid.UUID
    name: str = Field(min_length=2, max_length=200)
    area_name: str | None = Field(default=None, max_length=200)
    state: str = Field(default="Punjab", min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=120)
    constituency: str | None = Field(default=None, max_length=150)
    village: str | None = Field(default=None, max_length=150)
    ward: str | None = Field(default=None, max_length=100)
    address: str | None = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_meters: int = Field(default=500, ge=50, le=100000)
    boundary_geojson: dict[str, Any] | None = None
    accuracy_threshold_meters: int = Field(default=100, ge=10, le=2000)
    assigned_team_id: uuid.UUID | None = None
    assigned_worker_id: uuid.UUID | None = None


class SurveyAreaUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    area_name: str | None = Field(default=None, max_length=200)
    state: str | None = Field(default=None, min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=120)
    constituency: str | None = Field(default=None, max_length=150)
    village: str | None = Field(default=None, max_length=150)
    ward: str | None = Field(default=None, max_length=100)
    address: str | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_meters: int | None = Field(default=None, ge=50, le=100000)
    boundary_geojson: dict[str, Any] | None = None
    accuracy_threshold_meters: int | None = Field(default=None, ge=10, le=2000)
    assigned_team_id: uuid.UUID | None = None
    assigned_worker_id: uuid.UUID | None = None
    is_active: bool | None = None


class SurveyAreaOut(BaseModel):
    id: uuid.UUID
    survey_id: uuid.UUID
    survey_title: str
    name: str
    area_name: str | None
    state: str
    district: str | None
    constituency: str | None
    village: str | None
    ward: str | None
    address: str | None
    latitude: float
    longitude: float
    radius_meters: int
    boundary_geojson: dict[str, Any] | None = None
    accuracy_threshold_meters: int = 100
    assigned_team_id: uuid.UUID | None
    assigned_team_name: str | None = None
    assigned_worker_id: uuid.UUID | None
    assigned_worker_name: str | None = None
    is_active: bool
    total_tasks: int = 0
    completed_tasks: int = 0
    submitted_responses: int = 0


class HeatmapPointOut(BaseModel):
    latitude: float
    longitude: float
    status: str
    risk_level: str | None = None
