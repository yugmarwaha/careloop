"""add conflicts.prompt_version: the prompt that found a C5

Revision ID: e7c5a91b3d40
Revises: 1083d581a573
Create Date: 2026-12-02 01:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'e7c5a91b3d40'
down_revision: str | Sequence[str] | None = '1083d581a573'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('conflicts', sa.Column('prompt_version', sa.String(length=32), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('conflicts', 'prompt_version')
