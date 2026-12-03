"""phase3 geo hierarchy on survey_locations

Revision ID: 20261201_0008
Revises: 20261201_0007
Create Date: 2026-12-02 09:35:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261201_0008"
down_revision: Union[str, None] = "20261201_0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("survey_locations", sa.Column("area_name", sa.String(length=200), nullable=True))
    op.add_column(
        "survey_locations",
        sa.Column("state", sa.String(length=100), nullable=False, server_default="Punjab"),
    )
    op.add_column("survey_locations", sa.Column("district", sa.String(length=120), nullable=True))
    op.add_column("survey_locations", sa.Column("constituency", sa.String(length=150), nullable=True))
    op.add_column("survey_locations", sa.Column("village", sa.String(length=150), nullable=True))
    op.add_column("survey_locations", sa.Column("ward", sa.String(length=100), nullable=True))
    op.add_column(
        "survey_locations",
        sa.Column("assigned_team_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "survey_locations",
        sa.Column("assigned_worker_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "survey_locations",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_survey_locations_state", "survey_locations", ["state"], unique=False)
    op.create_index("ix_survey_locations_district", "survey_locations", ["district"], unique=False)
    op.create_index(
        "ix_survey_locations_assigned_team_id",
        "survey_locations",
        ["assigned_team_id"],
        unique=False,
    )
    op.create_index(
        "ix_survey_locations_assigned_worker_id",
        "survey_locations",
        ["assigned_worker_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_survey_locations_team",
        "survey_locations",
        "teams",
        ["assigned_team_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_survey_locations_worker",
        "survey_locations",
        "users",
        ["assigned_worker_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_survey_locations_worker", "survey_locations", type_="foreignkey")
    op.drop_constraint("fk_survey_locations_team", "survey_locations", type_="foreignkey")
    op.drop_index("ix_survey_locations_assigned_worker_id", table_name="survey_locations")
    op.drop_index("ix_survey_locations_assigned_team_id", table_name="survey_locations")
    op.drop_index("ix_survey_locations_district", table_name="survey_locations")
    op.drop_index("ix_survey_locations_state", table_name="survey_locations")
    op.drop_column("survey_locations", "is_active")
    op.drop_column("survey_locations", "assigned_worker_id")
    op.drop_column("survey_locations", "assigned_team_id")
    op.drop_column("survey_locations", "ward")
    op.drop_column("survey_locations", "village")
    op.drop_column("survey_locations", "constituency")
    op.drop_column("survey_locations", "district")
    op.drop_column("survey_locations", "state")
    op.drop_column("survey_locations", "area_name")
