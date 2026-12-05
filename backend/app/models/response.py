import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class SurveyResponse(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "survey_responses"

    idempotency_key: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), unique=True, nullable=False, default=uuid.uuid4
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    survey_version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_versions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    worker_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(
        String(30), default="draft", nullable=False, index=True
    )  # draft | submitted | under_review | approved | rejected | correction_requested
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gps_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    gps_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    gps_accuracy_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_verification_status: Mapped[str | None] = mapped_column(String(30), nullable=True)
    location_verification_details: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    is_offline_sync: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    quality_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    risk_level: Mapped[str | None] = mapped_column(String(20), nullable=True)  # low | medium | high

    task: Mapped["Task"] = relationship("Task", lazy="selectin")
    worker: Mapped["User"] = relationship("User", lazy="selectin")
    answers: Mapped[list["ResponseAnswer"]] = relationship(
        "ResponseAnswer", back_populates="response", cascade="all, delete-orphan", lazy="selectin"
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        "Attachment", back_populates="response", cascade="all, delete-orphan", lazy="selectin"
    )
    quality_flags: Mapped[list["QualityFlag"]] = relationship(
        "QualityFlag", back_populates="response", cascade="all, delete-orphan", lazy="selectin"
    )
    reviews: Mapped[list["ResponseReview"]] = relationship(
        "ResponseReview",
        back_populates="response",
        cascade="all, delete-orphan",
        order_by="ResponseReview.created_at.desc()",
        lazy="selectin",
    )


class ResponseAnswer(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "response_answers"
    __table_args__ = (UniqueConstraint("response_id", "question_id", name="uq_response_question"),)

    response_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_responses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("questions.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    answer_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    answer_numeric: Mapped[float | None] = mapped_column(Float, nullable=True)
    answer_json: Mapped[Any | None] = mapped_column(JSONB, nullable=True)

    response: Mapped["SurveyResponse"] = relationship("SurveyResponse", back_populates="answers")


class Attachment(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "attachments"

    response_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_responses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    question_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("questions.id", ondelete="SET NULL"), nullable=True
    )
    uploaded_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    response: Mapped["SurveyResponse"] = relationship("SurveyResponse", back_populates="attachments")
