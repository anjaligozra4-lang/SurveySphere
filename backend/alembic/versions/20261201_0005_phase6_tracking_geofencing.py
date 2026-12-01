"""phase6 tracking sessions location updates geofencing

Revision ID: 20261201_0005
Revises: 20261201_0004
Create Date: 2026-12-01 23:38:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261201_0005"
down_revision: Union[str, None] = "20261201_0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "tracking_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("worker_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("consent_given", sa.Boolean(), nullable=False),
        sa.Column("consent_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="active"),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["worker_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_tracking_sessions_status", "tracking_sessions", ["status"], unique=False)
    op.create_index("ix_tracking_sessions_task_id", "tracking_sessions", ["task_id"], unique=False)
    op.create_index("ix_tracking_sessions_worker_id", "tracking_sessions", ["worker_id"], unique=False)

    op.create_table(
        "location_updates",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("accuracy_meters", sa.Float(), nullable=False, server_default="0"),
        sa.Column("speed_mps", sa.Float(), nullable=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["session_id"], ["tracking_sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_location_updates_recorded_at", "location_updates", ["recorded_at"], unique=False)
    op.create_index("ix_location_updates_session_id", "location_updates", ["session_id"], unique=False)

    op.create_table(
        "geofence_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(length=30), nullable=False),
        sa.Column("distance_meters", sa.Float(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["location_id"], ["survey_locations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["session_id"], ["tracking_sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_geofence_events_session_id", "geofence_events", ["session_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_geofence_events_session_id", table_name="geofence_events")
    op.drop_table("geofence_events")
    op.drop_index("ix_location_updates_session_id", table_name="location_updates")
    op.drop_index("ix_location_updates_recorded_at", table_name="location_updates")
    op.drop_table("location_updates")
    op.drop_index("ix_tracking_sessions_worker_id", table_name="tracking_sessions")
    op.drop_index("ix_tracking_sessions_task_id", table_name="tracking_sessions")
    op.drop_index("ix_tracking_sessions_status", table_name="tracking_sessions")
    op.drop_table("tracking_sessions")
