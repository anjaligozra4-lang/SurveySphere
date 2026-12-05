"""Support worker assignment batches, scheduled tasks, and durable email delivery.

Revision ID: 20261205_0011
Revises: 20261204_0010
Create Date: 2026-12-05 11:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261205_0011"
down_revision: Union[str, None] = "20261204_0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "tasks",
        sa.Column("assignment_group_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "tasks",
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "tasks",
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        """
        UPDATE tasks
        SET assignment_group_id = id,
            assigned_at = COALESCE(assigned_at, created_at)
        WHERE assigned_to_id IS NOT NULL
        """
    )
    op.create_index("ix_tasks_assignment_group_id", "tasks", ["assignment_group_id"])
    op.create_index("ix_tasks_start_at", "tasks", ["start_at"])
    op.create_unique_constraint(
        "uq_task_group_worker", "tasks", ["assignment_group_id", "assigned_to_id"]
    )
    op.add_column(
        "survey_responses",
        sa.Column("location_verification_status", sa.String(length=30), nullable=True),
    )
    op.add_column(
        "survey_responses",
        sa.Column("location_verification_details", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "location_updates",
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.add_column(
        "tracking_sessions",
        sa.Column(
            "location_status",
            sa.String(length=30),
            server_default="unavailable",
            nullable=False,
        ),
    )

    op.create_table(
        "email_outbox",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_key", sa.String(length=255), nullable=False),
        sa.Column("event_type", sa.String(length=60), nullable=False),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("recipient_email", sa.String(length=255), nullable=False),
        sa.Column("subject", sa.String(length=255), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.String(length=200), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["recipient_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("event_key", name="uq_email_outbox_event_key"),
    )
    op.create_index("ix_email_outbox_recipient_user_id", "email_outbox", ["recipient_user_id"])
    op.create_index("ix_email_outbox_task_id", "email_outbox", ["task_id"])
    op.create_index("ix_email_outbox_status", "email_outbox", ["status"])
    op.create_index("ix_email_outbox_event_type", "email_outbox", ["event_type"])
    op.create_index("ix_email_outbox_available_at", "email_outbox", ["available_at"])


def downgrade() -> None:
    op.drop_index("ix_email_outbox_available_at", table_name="email_outbox")
    op.drop_index("ix_email_outbox_status", table_name="email_outbox")
    op.drop_index("ix_email_outbox_event_type", table_name="email_outbox")
    op.drop_index("ix_email_outbox_task_id", table_name="email_outbox")
    op.drop_index("ix_email_outbox_recipient_user_id", table_name="email_outbox")
    op.drop_table("email_outbox")
    op.drop_column("tracking_sessions", "location_status")
    op.drop_column("location_updates", "received_at")
    op.drop_column("survey_responses", "location_verification_details")
    op.drop_column("survey_responses", "location_verification_status")
    op.drop_constraint("uq_task_group_worker", "tasks", type_="unique")
    op.drop_index("ix_tasks_start_at", table_name="tasks")
    op.drop_index("ix_tasks_assignment_group_id", table_name="tasks")
    op.drop_column("tasks", "assigned_at")
    op.drop_column("tasks", "start_at")
    op.drop_column("tasks", "assignment_group_id")
