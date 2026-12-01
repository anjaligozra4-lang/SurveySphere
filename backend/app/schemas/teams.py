from datetime import datetime
import uuid

from pydantic import BaseModel, Field


class TeamMemberSummary(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    phone: str | None = None
    is_active: bool
    joined_at: datetime


class TeamSummary(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    supervisor_id: uuid.UUID | None
    supervisor_name: str | None
    is_active: bool
    member_count: int
    created_at: datetime
    updated_at: datetime


class TeamDetailResponse(TeamSummary):
    members: list[TeamMemberSummary]


class TeamCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    supervisor_id: uuid.UUID | None = None
    worker_ids: list[uuid.UUID] = Field(default_factory=list)


class TeamUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    supervisor_id: uuid.UUID | None = None
    is_active: bool | None = None


class TeamMemberAddRequest(BaseModel):
    user_id: uuid.UUID


class TeamTransferRequest(BaseModel):
    user_id: uuid.UUID
    target_team_id: uuid.UUID


class TeamPerformanceResponse(BaseModel):
    team_id: uuid.UUID
    team_name: str
    active_members: int
    total_tasks: int
    completed_tasks: int
    overdue_tasks: int
    submitted_responses: int
    approved_responses: int
