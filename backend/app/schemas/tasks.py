from datetime import datetime, timezone
from typing import Literal
import uuid

from pydantic import BaseModel, Field, field_validator, model_validator

TaskPriorityLiteral = Literal["low", "medium", "high", "urgent"]
TaskStatusLiteral = Literal[
    "pending",
    "assigned",
    "accepted",
    "in_progress",
    "paused",
    "submitted",
    "under_review",
    "completed",
    "rejected",
    "cancelled",
]


class TaskCreateRequest(BaseModel):
    survey_id: uuid.UUID
    parent_campaign_id: uuid.UUID | None = None
    team_id: uuid.UUID | None = None
    assigned_to_id: uuid.UUID | None = None
    assigned_to_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    location_id: uuid.UUID | None = None
    title: str = Field(min_length=3, max_length=255)
    instructions: str | None = None
    priority: TaskPriorityLiteral = "medium"
    start_at: datetime | None = None
    deadline: datetime | None = None

    @field_validator("start_at", "deadline")
    @classmethod
    def normalize_schedule_timezone(cls, value: datetime | None) -> datetime | None:
        return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value

    @model_validator(mode="after")
    def unique_assignees(self) -> "TaskCreateRequest":
        ids = self.assigned_to_ids + ([self.assigned_to_id] if self.assigned_to_id else [])
        if len(ids) != len(set(ids)):
            raise ValueError("Worker assignments must not contain duplicate users")
        return self


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=255)
    instructions: str | None = None
    priority: TaskPriorityLiteral | None = None
    start_at: datetime | None = None
    deadline: datetime | None = None
    location_id: uuid.UUID | None = None

    @field_validator("start_at", "deadline")
    @classmethod
    def normalize_schedule_timezone(cls, value: datetime | None) -> datetime | None:
        return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value


class TaskAssignRequest(BaseModel):
    parent_campaign_id: uuid.UUID | None = None
    team_id: uuid.UUID | None = None
    assigned_to_id: uuid.UUID | None = None
    assigned_to_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    note: str | None = None

    @model_validator(mode="after")
    def unique_assignees(self) -> "TaskAssignRequest":
        if self.assigned_to_ids is not None and len(self.assigned_to_ids) != len(set(self.assigned_to_ids)):
            raise ValueError("Worker assignments must not contain duplicate users")
        return self


class TaskStatusUpdateRequest(BaseModel):
    status: TaskStatusLiteral
    note: str | None = None


class TaskAssistanceRequest(BaseModel):
    message: str = Field(min_length=3, max_length=1000)


class TaskHistoryItem(BaseModel):
    id: uuid.UUID
    changed_by_id: uuid.UUID
    from_status: str | None
    to_status: str
    note: str | None
    created_at: datetime


class TaskSummary(BaseModel):
    id: uuid.UUID
    survey_id: uuid.UUID
    survey_title: str
    parent_campaign_id: uuid.UUID | None = None
    parent_campaign_title: str | None = None
    survey_version_id: uuid.UUID
    assignment_group_id: uuid.UUID | None = None
    assignment_group_worker_ids: list[uuid.UUID] = Field(default_factory=list)
    team_id: uuid.UUID | None
    team_name: str | None
    assigned_to_id: uuid.UUID | None
    assigned_to_name: str | None
    assigned_to_email: str | None = None
    location_id: uuid.UUID | None
    location_name: str | None
    location_state: str | None = None
    location_district: str | None = None
    location_constituency: str | None = None
    location_latitude: float | None = None
    location_longitude: float | None = None
    location_radius_meters: int | None = None
    location_boundary_geojson: dict | None = None
    title: str
    instructions: str | None
    priority: str
    status: str
    start_at: datetime | None = None
    assigned_at: datetime | None = None
    deadline: datetime | None
    is_overdue: bool = False
    notification_status: Literal["pending", "sent", "failed"] = "pending"
    notification_error: str | None = None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class TaskNotificationEvent(BaseModel):
    event_type: str
    status: str
    attempts: int
    available_at: datetime
    sent_at: datetime | None
    last_error: str | None


class TaskDetailResponse(TaskSummary):
    history: list[TaskHistoryItem]
    notification_history: list[TaskNotificationEvent] = Field(default_factory=list)


class WorkerRecommendation(BaseModel):
    worker_id: uuid.UUID
    full_name: str
    email: str
    active_task_count: int
    distance_km: float | None = None
    score: float
    reasons: list[str]


class TaskAssignmentPermissionsResponse(BaseModel):
    can_assign_tasks: bool
