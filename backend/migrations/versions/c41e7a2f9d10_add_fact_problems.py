"""add facts.problems: why a fact is Unverified

Revision ID: c41e7a2f9d10
Revises: b28edc633077
Create Date: 2026-11-28 18:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'c41e7a2f9d10'
down_revision: str | Sequence[str] | None = 'b28edc633077'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'facts',
        sa.Column(
            'problems',
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'),
            server_default='[]',
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('facts', 'problems')
