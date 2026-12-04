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


class SurveyCategory(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "survey_categories"

    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )


class Survey(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "surveys"

    title: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    parent_survey_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("surveys.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    target_audience: Mapped[str | None] = mapped_column(String(255), nullable=True)
    objective: Mapped[str | None] = mapped_column(Text, nullable=True)
    instructions: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30), default="draft", nullable=False, index=True
    )  # draft | published | archived
    start_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    end_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    response_target: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    category: Mapped["SurveyCategory | None"] = relationship("SurveyCategory", lazy="selectin")
    parent_survey: Mapped["Survey | None"] = relationship(
        "Survey", remote_side="Survey.id", lazy="selectin"
    )
    versions: Mapped[list["SurveyVersion"]] = relationship(
        "SurveyVersion",
        back_populates="survey",
        cascade="all, delete-orphan",
        order_by="SurveyVersion.version_number.desc()",
    )
    locations: Mapped[list["SurveyLocation"]] = relationship(
        "SurveyLocation", back_populates="survey", cascade="all, delete-orphan"
    )
    assignments: Mapped[list["SurveyAssignment"]] = relationship(
        "SurveyAssignment", back_populates="survey", cascade="all, delete-orphan"
    )


class SurveyVersion(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "survey_versions"
    __table_args__ = (UniqueConstraint("survey_id", "version_number", name="uq_survey_version"),)

    survey_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("surveys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    survey: Mapped["Survey"] = relationship("Survey", back_populates="versions")
    sections: Mapped[list["SurveySection"]] = relationship(
        "SurveySection",
        back_populates="version",
        cascade="all, delete-orphan",
        order_by="SurveySection.order_index.asc()",
    )
    questions: Mapped[list["Question"]] = relationship(
        "Question",
        back_populates="version",
        cascade="all, delete-orphan",
        order_by="Question.order_index.asc()",
    )


class SurveySection(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "survey_sections"

    version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_versions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    version: Mapped["SurveyVersion"] = relationship("SurveyVersion", back_populates="sections")
    questions: Mapped[list["Question"]] = relationship("Question", back_populates="section")


class Question(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "questions"

    version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_versions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    section_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_sections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    question_type: Mapped[str] = mapped_column(String(40), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    help_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    validation_rules_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    version: Mapped["SurveyVersion"] = relationship("SurveyVersion", back_populates="questions")
    section: Mapped["SurveySection | None"] = relationship("SurveySection", back_populates="questions")
    options: Mapped[list["QuestionOption"]] = relationship(
        "QuestionOption",
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="QuestionOption.order_index.asc()",
        lazy="selectin",
    )
    conditions: Mapped[list["QuestionCondition"]] = relationship(
        "QuestionCondition",
        foreign_keys="QuestionCondition.target_question_id",
        back_populates="target_question",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class QuestionOption(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "question_options"

    question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    value: Mapped[str] = mapped_column(String(255), nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    question: Mapped["Question"] = relationship("Question", back_populates="options")


class QuestionCondition(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "question_conditions"

    target_question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False
    )
    operator: Mapped[str] = mapped_column(
        String(30), nullable=False
    )  # equals | not_equals | contains | gt | lt | in
    expected_value_json: Mapped[Any] = mapped_column(JSONB, nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False, default="show")  # show|hide|skip_to

    target_question: Mapped["Question"] = relationship(
        "Question", foreign_keys=[target_question_id], back_populates="conditions"
    )


class QuestionTemplate(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "question_templates"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    question_type: Mapped[str] = mapped_column(String(40), nullable=False)
    template_json: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    is_shared: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )


class SurveyLocation(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "survey_locations"

    survey_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("surveys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    area_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    state: Mapped[str] = mapped_column(String(100), nullable=False, default="Punjab", index=True)
    district: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    constituency: Mapped[str | None] = mapped_column(String(150), nullable=True)
    village: Mapped[str | None] = mapped_column(String(150), nullable=True)
    ward: Mapped[str | None] = mapped_column(String(100), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    radius_meters: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    boundary_geojson: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    accuracy_threshold_meters: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    assigned_team_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("teams.id", ondelete="SET NULL"), nullable=True, index=True
    )
    assigned_worker_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    survey: Mapped["Survey"] = relationship("Survey", back_populates="locations")
    assigned_team: Mapped["Team | None"] = relationship("Team", lazy="selectin")
    assigned_worker: Mapped["User | None"] = relationship("User", lazy="selectin")


class SurveyAssignment(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "survey_assignments"
    __table_args__ = (UniqueConstraint("survey_id", "supervisor_id", name="uq_survey_supervisor"),)

    survey_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("surveys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    supervisor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assigned_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    survey: Mapped["Survey"] = relationship("Survey", back_populates="assignments")
    supervisor: Mapped["User"] = relationship("User", foreign_keys=[supervisor_id], lazy="selectin")
