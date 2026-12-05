from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, Field

TaskPriorityLiteral = Literal["low", "medium", "high", "urgent"]
TaskStatusLiteral = Literal[
    "pending",
    "assigned",
    "accepted",
    "in_progress",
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
    location_id: uuid.UUID | None = None
    title: str = Field(min_length=3, max_length=255)
    instructions: str | None = None
    priority: TaskPriorityLiteral = "medium"
    deadline: datetime | None = None


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=255)
    instructions: str | None = None
    priority: TaskPriorityLiteral | None = None
    deadline: datetime | None = None
    location_id: uuid.UUID | None = None


class TaskAssignRequest(BaseModel):
    parent_campaign_id: uuid.UUID | None = None
    team_id: uuid.UUID | None = None
    assigned_to_id: uuid.UUID | None = None
    note: str | None = None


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
    team_id: uuid.UUID | None
    team_name: str | None
    assigned_to_id: uuid.UUID | None
    assigned_to_name: str | None
    assigned_to_email: str | None = None
    location_id: uuid.UUID | None
    location_name: str | None
    location_district: str | None = None
    location_constituency: str | None = None
    location_latitude: float | None = None
    location_longitude: float | None = None
    location_radius_meters: int | None = None
    title: str
    instructions: str | None
    priority: str
    status: str
    deadline: datetime | None
    is_overdue: bool = False
    notification_status: Literal["pending", "sent", "failed"] = "pending"
    notification_error: str | None = None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class TaskDetailResponse(TaskSummary):
    history: list[TaskHistoryItem]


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
