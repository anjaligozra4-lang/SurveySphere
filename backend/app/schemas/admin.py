from datetime import datetime
from typing import Any
import uuid

from pydantic import BaseModel, Field


class AuditLogEntry(BaseModel):
    id: int
    actor_id: uuid.UUID | None
    actor_email: str | None = None
    action: str
    resource_type: str
    resource_id: str | None
    metadata_json: dict[str, Any] | None
    ip_address: str | None
    created_at: datetime


class AuditLogListResponse(BaseModel):
    items: list[AuditLogEntry]
    total: int


class SystemSettingsPayload(BaseModel):
    location_update_interval_seconds: int = Field(default=20, ge=5, le=300)
    location_history_retention_days: int = Field(default=90, ge=7, le=3650)
    audit_log_retention_days: int = Field(default=365, ge=30, le=3650)
    allow_supervisor_team_edits: bool = True
    allow_supervisor_task_assignment: bool = False
    default_geofence_radius_meters: int = Field(default=500, ge=50, le=50000)
    geofence_accuracy_threshold_meters: int = Field(default=100, ge=10, le=2000)
    notification_digest_enabled: bool = True
    require_gps_for_field_surveys: bool = False


class AdminOverviewResponse(BaseModel):
    total_users: int
    active_users: int
    admins_count: int
    supervisors_count: int
    field_workers_count: int
    active_teams_count: int
    live_workers_count: int = 0
    total_surveys: int
    active_surveys: int
    total_tasks: int
    pending_tasks: int = 0
    completed_tasks: int = 0
    overdue_tasks: int
    total_responses: int
    flagged_responses: int
    recent_audit_events: list[AuditLogEntry]
