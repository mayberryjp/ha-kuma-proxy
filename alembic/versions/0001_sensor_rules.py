"""Create sensor inventory, desired conditions, and sync status."""
import sqlalchemy as sa

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ha_kuma_sensors",
        sa.Column("entity_id", sa.String(255), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("unit", sa.String(100)),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("device", sa.String(255)),
        sa.Column("integration", sa.String(255)),
        sa.Column("present", sa.Boolean(), nullable=False),
        sa.Column("last_seen", sa.String(50), nullable=False),
    )
    op.create_table(
        "ha_kuma_rules",
        sa.Column("entity_id", sa.String(255),
                  sa.ForeignKey("ha_kuma_sensors.entity_id"), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("operator", sa.String(5), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("interval", sa.Integer(), nullable=False),
        sa.Column("monitor_id", sa.Integer(), unique=True),
        sa.Column("deleting", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(30), nullable=False),
        sa.Column("error", sa.Text()),
        sa.Column("uncertain_create", sa.Boolean(), nullable=False),
        sa.Column("applied_hash", sa.String(64)),
        sa.Column("marker", sa.String(100), nullable=False, unique=True),
    )
    op.create_table(
        "ha_kuma_sync_state",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("last_success", sa.String(50)),
        sa.Column("error", sa.Text()),
        sa.Column("grouping_warning", sa.Text()),
    )


def downgrade() -> None:
    op.drop_table("ha_kuma_sync_state")
    op.drop_table("ha_kuma_rules")
    op.drop_table("ha_kuma_sensors")
