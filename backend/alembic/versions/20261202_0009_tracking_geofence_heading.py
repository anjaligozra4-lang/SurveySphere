"""Add heading_deg to location_updates and polygon/accuracy geofence fields to survey_locations.

Revision ID: 20261202_0009
Revises: 20261201_0008
Create Date: 2026-12-02 21:45:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261202_0009"
down_revision: Union[str, None] = "20261201_0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("location_updates", sa.Column("heading_deg", sa.Float(), nullable=True))
    op.add_column(
        "survey_locations",
        sa.Column("boundary_geojson", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "survey_locations",
        sa.Column(
            "accuracy_threshold_meters",
            sa.Integer(),
            nullable=False,
            server_default="100",
        ),
    )


def downgrade() -> None:
    op.drop_column("survey_locations", "accuracy_threshold_meters")
    op.drop_column("survey_locations", "boundary_geojson")
    op.drop_column("location_updates", "heading_deg")
