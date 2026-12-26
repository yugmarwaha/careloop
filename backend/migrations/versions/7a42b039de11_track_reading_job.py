"""Identify the RQ job that owns an in-progress document read."""

import sqlalchemy as sa
from alembic import op

revision = "7a42b039de11"
down_revision = "5316d786b3c0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("reading_job_id", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "reading_job_id")
