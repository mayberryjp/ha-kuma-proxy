"""Persist independently configurable availability and value checks."""
import sqlalchemy as sa

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("ha_kuma_rules") as batch:
        batch.add_column(sa.Column(
            "availability_check", sa.Boolean(), nullable=False, server_default=sa.true(),
        ))
        batch.add_column(sa.Column(
            "value_check", sa.Boolean(), nullable=False, server_default=sa.true(),
        ))


def downgrade() -> None:
    with op.batch_alter_table("ha_kuma_rules") as batch:
        batch.drop_column("value_check")
        batch.drop_column("availability_check")
