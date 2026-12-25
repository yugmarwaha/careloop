"""one Generating summary per patient: a partial unique index on summaries.patient_id

Revision ID: f4b8d2e61c93
Revises: e7c5a91b3d40
Create Date: 2026-12-05 15:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'f4b8d2e61c93'
down_revision: str | Sequence[str] | None = 'e7c5a91b3d40'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_GENERATING = sa.text("status = 'generating'")


def upgrade() -> None:
    """Upgrade schema.

    Before this index, a request let a new attempt start once the last one was past the
    job timeout, and the old one stayed Generating, so a patient can have several.
    Every one but the newest is a lost job, failed here with the reason the app gives a
    lost job (`summary.fail_lost_attempts`); the index could not be built otherwise."""
    op.execute(
        "UPDATE summaries AS s SET status = 'failed', finished_at = now(), "
        "failure_reason = 'The summary could not be made. It was still not written "
        "after 10 minutes. The last summary is unchanged. Try Generate again.' "
        "WHERE s.status = 'generating' AND s.id < ("
        "SELECT max(t.id) FROM summaries AS t "
        "WHERE t.patient_id = s.patient_id AND t.status = 'generating')"
    )
    op.create_index('uq_summaries_one_generating', 'summaries', ['patient_id'], unique=True,
                    postgresql_where=_GENERATING, sqlite_where=_GENERATING)


def downgrade() -> None:
    """Downgrade schema. The attempts failed on the way up stay Failed."""
    op.drop_index('uq_summaries_one_generating', table_name='summaries',
                  postgresql_where=_GENERATING, sqlite_where=_GENERATING)
