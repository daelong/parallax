"""Allow user-created worlds without a preset scenario."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("worlds", "scenario_id", existing_type=sa.Text(), nullable=True)


def downgrade() -> None:
    op.alter_column("worlds", "scenario_id", existing_type=sa.Text(), nullable=False)
