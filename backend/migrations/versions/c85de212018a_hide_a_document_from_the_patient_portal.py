"""hide a document from the patient portal

Revision ID: c85de212018a
Revises: a84277dad8af
Create Date: 2026-12-05 17:34:56.672749

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'c85de212018a'
down_revision: str | Sequence[str] | None = 'a84277dad8af'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# PostgreSQL's own default name, written out so downgrade() can drop it.
HIDDEN_BY_FK = "documents_portal_hidden_by_fkey"
CHECK = "ck_documents_portal_hidden"


def upgrade() -> None:
    """Upgrade schema.

    Every document stays shown: the three columns start null, which the check allows."""
    op.add_column('documents', sa.Column('portal_hidden_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('documents', sa.Column('portal_hidden_by', sa.Integer(), nullable=True))
    op.add_column('documents', sa.Column('portal_hidden_reason', sa.String(length=1000), nullable=True))
    op.create_foreign_key(HIDDEN_BY_FK, 'documents', 'users', ['portal_hidden_by'], ['id'])
    op.create_check_constraint(
        CHECK,
        'documents',
        "(portal_hidden_at IS NULL) = (portal_hidden_by IS NULL) "
        "AND (portal_hidden_at IS NULL) = (portal_hidden_reason IS NULL)",
    )


def downgrade() -> None:
    """Downgrade schema. Which documents were hidden, and why, is lost; the audit log
    keeps each hiding and showing."""
    op.drop_constraint(CHECK, 'documents', type_='check')
    op.drop_constraint(HIDDEN_BY_FK, 'documents', type_='foreignkey')
    op.drop_column('documents', 'portal_hidden_reason')
    op.drop_column('documents', 'portal_hidden_by')
    op.drop_column('documents', 'portal_hidden_at')
