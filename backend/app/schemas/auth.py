from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import AppEmail


class UserSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: AppEmail
    full_name: str
    phone: str | None = None
    avatar_url: str | None = None
    role: str
    is_active: bool
    can_create_survey_drafts: bool
    last_login_at: datetime | None = None
    created_at: datetime


class LoginRequest(BaseModel):
    email: AppEmail
    password: str = Field(min_length=1, max_length=200)
    remember_me: bool = False
    expected_role: Literal["admin", "supervisor", "field_worker"] | None = None


class RegisterRequest(BaseModel):
    role: Literal["admin", "supervisor", "field_worker"]
    full_name: str = Field(min_length=2, max_length=150)
    email: AppEmail
    phone: str | None = Field(default=None, max_length=30)
    password: str = Field(min_length=8, max_length=128)


class RegisterResponse(BaseModel):
    message: str
    email: AppEmail
    role: str
    requires_email_verification: bool = False
    email_sent: bool = False


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=16, max_length=512)


class ResendVerificationRequest(BaseModel):
    email: AppEmail


class TokenPairResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserSummary


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=10)


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: AppEmail


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    avatar_url: str | None = Field(default=None, max_length=500)


class SessionInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    ip_address: str | None
    user_agent: str | None
    remember_me: bool
    expires_at: datetime
    last_seen_at: datetime
    created_at: datetime
    is_current: bool = False


class MessageResponse(BaseModel):
    message: str
