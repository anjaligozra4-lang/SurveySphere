import uuid
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import UUIDPrimaryKeyMixin, utcnow


class QualityFlag(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "quality_flags"

    response_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_responses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    rule_code: Mapped[str] = mapped_column(String(80), nullable=False)
    detector_type: Mapped[str] = mapped_column(String(20), nullable=False, default="rule")  # rule|ml
    severity: Mapped[str] = mapped_column(String(20), nullable=False)  # low|medium|high
    score_impact: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    response: Mapped["SurveyResponse"] = relationship("SurveyResponse", back_populates="quality_flags")


class ResponseReview(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "response_reviews"

    response_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_responses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    reviewer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    decision: Mapped[str] = mapped_column(
        String(30), nullable=False
    )  # approved | rejected | correction_requested
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    correction_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    response: Mapped["SurveyResponse"] = relationship("SurveyResponse", back_populates="reviews")
    reviewer: Mapped["User"] = relationship("User", lazy="selectin")
