"""phase7 quality flags and response reviews

Revision ID: 20261201_0006
Revises: 20261201_0005
Create Date: 2026-12-01 23:44:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261201_0006"
down_revision: Union[str, None] = "20261201_0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "quality_flags",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("response_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("rule_code", sa.String(length=80), nullable=False),
        sa.Column("detector_type", sa.String(length=20), nullable=False, server_default="rule"),
        sa.Column("severity", sa.String(length=20), nullable=False),
        sa.Column("score_impact", sa.Float(), nullable=False, server_default="0"),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["response_id"], ["survey_responses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_quality_flags_response_id", "quality_flags", ["response_id"], unique=False)

    op.create_table(
        "response_reviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("response_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reviewer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("decision", sa.String(length=30), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("correction_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["response_id"], ["survey_responses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_response_reviews_response_id", "response_reviews", ["response_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_response_reviews_response_id", table_name="response_reviews")
    op.drop_table("response_reviews")
    op.drop_index("ix_quality_flags_response_id", table_name="quality_flags")
    op.drop_table("quality_flags")
