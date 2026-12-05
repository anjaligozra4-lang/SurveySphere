from datetime import datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, Field


class AnswerInput(BaseModel):
    question_id: uuid.UUID
    answer_text: str | None = None
    answer_numeric: float | None = None
    answer_json: Any | None = None


class ResponseDraftRequest(BaseModel):
    idempotency_key: uuid.UUID = Field(default_factory=uuid.uuid4)
    task_id: uuid.UUID
    started_at: datetime | None = None
    gps_latitude: float | None = Field(default=None, ge=-90, le=90)
    gps_longitude: float | None = Field(default=None, ge=-180, le=180)
    gps_accuracy_meters: float | None = Field(default=None, ge=0, le=10000)
    is_offline_sync: bool = False
    answers: list[AnswerInput] = Field(default_factory=list)


class ResponseSubmitPayload(BaseModel):
    started_at: datetime | None = None
    submitted_at: datetime | None = None
    duration_seconds: int | None = Field(default=None, ge=0)
    gps_latitude: float | None = Field(default=None, ge=-90, le=90)
    gps_longitude: float | None = Field(default=None, ge=-180, le=180)
    gps_accuracy_meters: float | None = Field(default=None, ge=0, le=10000)
    is_offline_sync: bool = False
    answers: list[AnswerInput] = Field(default_factory=list)


class ResponseAnswerOut(BaseModel):
    id: uuid.UUID
    question_id: uuid.UUID
    answer_text: str | None
    answer_numeric: float | None
    answer_json: Any | None


class AttachmentOut(BaseModel):
    id: uuid.UUID
    question_id: uuid.UUID | None
    file_name: str
    mime_type: str
    file_size_bytes: int
    created_at: datetime


class QualityFlagOut(BaseModel):
    id: uuid.UUID
    rule_code: str
    detector_type: str
    severity: str
    score_impact: float
    explanation: str
    created_at: datetime


class ResponseReviewOut(BaseModel):
    id: uuid.UUID
    reviewer_id: uuid.UUID
    reviewer_name: str | None = None
    decision: str
    reason: str
    correction_notes: str | None
    created_at: datetime


class ResponseReviewRequest(BaseModel):
    decision: Literal["approved", "rejected", "correction_requested"]
    reason: str = Field(min_length=3, max_length=1000)
    correction_notes: str | None = Field(default=None, max_length=2000)


class SurveyResponseOut(BaseModel):
    id: uuid.UUID
    idempotency_key: uuid.UUID
    task_id: uuid.UUID
    task_title: str | None = None
    survey_version_id: uuid.UUID
    worker_id: uuid.UUID
    worker_name: str | None = None
    status: str
    started_at: datetime | None
    submitted_at: datetime | None
    duration_seconds: int | None
    gps_latitude: float | None
    gps_longitude: float | None
    gps_accuracy_meters: float | None
    location_verification_status: str | None = None
    location_verification_details: dict[str, Any] | None = None
    is_offline_sync: bool
    quality_score: float | None
    risk_level: str | None
    answers: list[ResponseAnswerOut]
    attachments: list[AttachmentOut]
    quality_flags: list[QualityFlagOut] = Field(default_factory=list)
    reviews: list[ResponseReviewOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class OfflineSyncItem(BaseModel):
    idempotency_key: uuid.UUID
    task_id: uuid.UUID
    survey_version_id: uuid.UUID
    started_at: datetime | None = None
    submitted_at: datetime | None = None
    duration_seconds: int | None = Field(default=None, ge=0)
    gps_latitude: float | None = Field(default=None, ge=-90, le=90)
    gps_longitude: float | None = Field(default=None, ge=-180, le=180)
    gps_accuracy_meters: float | None = Field(default=None, ge=0, le=10000)
    answers: list[AnswerInput] = Field(default_factory=list)


class OfflineSyncBatchRequest(BaseModel):
    items: list[OfflineSyncItem] = Field(min_length=1, max_length=100)


class OfflineSyncItemResult(BaseModel):
    idempotency_key: uuid.UUID
    status: str  # synced | already_synced | conflict | error
    response_id: uuid.UUID | None = None
    detail: str | None = None


class OfflineSyncBatchResponse(BaseModel):
    results: list[OfflineSyncItemResult]
