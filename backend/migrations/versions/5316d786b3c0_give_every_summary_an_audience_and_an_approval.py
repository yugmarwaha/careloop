"""give every summary an audience and an approval

A patient overview is a summaries row with audience 'patient', which a clinician
approves for the patient portal (decision raggarwal24/015).

Revision ID: 5316d786b3c0
Revises: cd5dd3bd6d5e
Create Date: 2026-12-05 19:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '5316d786b3c0'
down_revision: str | Sequence[str] | None = 'cd5dd3bd6d5e'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_GENERATING = sa.text("status = 'generating'")
# PostgreSQL's own default name, written out so downgrade() can drop it.
APPROVED_BY_FK = "summaries_approved_by_fkey"


def upgrade() -> None:
    """Upgrade schema. Every summary so far is a clinician's, which the default says.
    The one-Generating index becomes one per patient and audience, so a clinician
    summary and a patient overview can be written at once."""
    op.add_column('summaries', sa.Column(
        'audience', sa.Enum('clinician', 'patient', name='audience', native_enum=False,
                            length=32),
        server_default='clinician', nullable=False))
    op.add_column('summaries', sa.Column('approved_by', sa.Integer(), nullable=True))
    op.add_column('summaries', sa.Column('approved_at', sa.DateTime(timezone=True),
                                         nullable=True))
    op.create_foreign_key(APPROVED_BY_FK, 'summaries', 'users', ['approved_by'], ['id'])
    op.drop_index('uq_summaries_one_generating', table_name='summaries',
                  postgresql_where=_GENERATING, sqlite_where=_GENERATING)
    op.create_index('uq_summaries_one_generating', 'summaries', ['patient_id', 'audience'],
                    unique=True, postgresql_where=_GENERATING, sqlite_where=_GENERATING)


def downgrade() -> None:
    """Downgrade schema. The patient overviews and their sentences are deleted first:
    without the audience they would read as clinician summaries."""
    op.execute("DELETE FROM summary_sentences WHERE summary_id IN "
               "(SELECT id FROM summaries WHERE audience = 'patient')")
    op.execute("DELETE FROM summaries WHERE audience = 'patient'")
    op.drop_index('uq_summaries_one_generating', table_name='summaries',
                  postgresql_where=_GENERATING, sqlite_where=_GENERATING)
    op.create_index('uq_summaries_one_generating', 'summaries', ['patient_id'], unique=True,
                    postgresql_where=_GENERATING, sqlite_where=_GENERATING)
    op.drop_constraint(APPROVED_BY_FK, 'summaries', type_='foreignkey')
    op.drop_column('summaries', 'approved_at')
    op.drop_column('summaries', 'approved_by')
    op.drop_column('summaries', 'audience')
