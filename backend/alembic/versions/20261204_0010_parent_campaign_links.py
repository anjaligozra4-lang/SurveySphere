"""Add parent_survey_id on surveys and parent_campaign_id on tasks.

Revision ID: 20261204_0010
Revises: 20261202_0009
Create Date: 2026-12-04 10:52:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261204_0010"
down_revision: Union[str, None] = "20261202_0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "surveys",
        sa.Column("parent_survey_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_surveys_parent_survey_id",
        "surveys",
        "surveys",
        ["parent_survey_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_surveys_parent_survey_id",
        "surveys",
        ["parent_survey_id"],
        unique=False,
    )

    op.add_column(
        "tasks",
        sa.Column("parent_campaign_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_tasks_parent_campaign_id",
        "tasks",
        "surveys",
        ["parent_campaign_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_tasks_parent_campaign_id",
        "tasks",
        ["parent_campaign_id"],
        unique=False,
    )

    op.execute(
        """
        UPDATE tasks
        SET parent_campaign_id = COALESCE(
            (SELECT s.parent_survey_id FROM surveys s WHERE s.id = tasks.survey_id),
            tasks.survey_id
        )
        WHERE tasks.parent_campaign_id IS NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_tasks_parent_campaign_id", table_name="tasks")
    op.drop_constraint("fk_tasks_parent_campaign_id", "tasks", type_="foreignkey")
    op.drop_column("tasks", "parent_campaign_id")

    op.drop_index("ix_surveys_parent_survey_id", table_name="surveys")
    op.drop_constraint("fk_surveys_parent_survey_id", "surveys", type_="foreignkey")
    op.drop_column("surveys", "parent_survey_id")
