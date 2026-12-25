"""add fact_reviews table

Revision ID: 46cbc957f286
Revises: b20e8681798f
Create Date: 2026-11-28 14:10:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '46cbc957f286'
down_revision: str | Sequence[str] | None = 'b20e8681798f'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('fact_reviews',
    sa.Column('fact_id', sa.Integer(), nullable=False),
    sa.Column('reviewed_by', sa.Integer(), nullable=False),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.ForeignKeyConstraint(['fact_id'], ['facts.id'], ),
    sa.ForeignKeyConstraint(['reviewed_by'], ['users.id'], ),
    sa.PrimaryKeyConstraint('fact_id')
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('fact_reviews')
