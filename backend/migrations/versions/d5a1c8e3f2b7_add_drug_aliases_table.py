"""add drug_aliases table

Revision ID: d5a1c8e3f2b7
Revises: 45ff281b8205
Create Date: 2026-11-30 10:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'd5a1c8e3f2b7'
down_revision: str | Sequence[str] | None = '45ff281b8205'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('drug_aliases',
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('generic_name', sa.String(length=100), nullable=False),
    sa.Column('drug_class', sa.Enum('penicillins', 'cephalosporins', 'sulfonamides', 'macrolides', 'fluoroquinolones', 'tetracyclines', 'nsaids', 'opioids', 'ace_inhibitors', 'statins', 'other', name='drugclass', native_enum=False, length=32), nullable=False),
    sa.Column('model_name', sa.String(length=64), nullable=False),
    sa.Column('prompt_version', sa.String(length=32), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('name')
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('drug_aliases')
