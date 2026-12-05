from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, Field

from app.schemas.auth import UserSummary
from app.schemas.common import AppEmail

RoleLiteral = Literal["admin", "supervisor", "field_worker"]


class UserCreateRequest(BaseModel):
    email: AppEmail
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    role: RoleLiteral
    is_active: bool = True
    can_create_survey_drafts: bool = False


class UserUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    role: RoleLiteral | None = None
    can_create_survey_drafts: bool | None = None


class UserResetAccessRequest(BaseModel):
    new_password: str | None = Field(default=None, min_length=8, max_length=128)
    send_reset_email: bool = False


class UserListResponse(BaseModel):
    items: list[UserSummary]
    total: int


class AuditActivityItem(BaseModel):
    id: int
    action: str
    resource_type: str
    resource_id: str | None
    metadata_json: dict | None
    ip_address: str | None
    created_at: datetime


class UserActivityResponse(BaseModel):
    user: UserSummary
    recent_audit_events: list[AuditActivityItem]
    active_session_count: int


InvitationStatusLiteral = Literal["pending", "accepted", "expired", "failed", "cancelled"]


class WorkerInviteRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: AppEmail
    phone: str | None = Field(default=None, max_length=30)
    team_id: uuid.UUID | None = None
    supervisor_id: uuid.UUID | None = None
    send_invitation_email: bool = True


class WorkerInvitationOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: AppEmail
    phone: str | None = None
    team_id: uuid.UUID | None = None
    team_name: str | None = None
    supervisor_name: str | None = None
    is_active: bool
    invitation_status: InvitationStatusLiteral
    expires_at: datetime | None = None
    email_sent: bool = False
    email_error: str | None = None
    assigned_tasks_count: int = 0
    assigned_campaigns: list[str] = Field(default_factory=list)
    created_at: datetime
