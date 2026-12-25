"""add conflicts table

Revision ID: 1083d581a573
Revises: d5a1c8e3f2b7
Create Date: 2026-11-30 01:30:06.696261

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '1083d581a573'
down_revision: str | Sequence[str] | None = 'd5a1c8e3f2b7'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    # First, because the conflicts' foreign keys point at it.
    op.create_unique_constraint('facts_id_patient_id_key', 'facts', ['id', 'patient_id'])
    op.create_table('conflicts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('patient_id', sa.Integer(), nullable=False),
    sa.Column('rule', sa.Enum('C1', 'C2', 'C3', 'C4', 'C5', name='conflictrule', native_enum=False, length=32), nullable=False),
    sa.Column('fact_a_id', sa.Integer(), nullable=False),
    sa.Column('fact_b_id', sa.Integer(), nullable=True),
    sa.Column('reasons', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    sa.Column('status', sa.Enum('open', 'resolved', 'dismissed', name='conflictstatus', native_enum=False, length=32), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('decided_by', sa.Integer(), nullable=True),
    sa.Column('decided_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('fact_a_id < fact_b_id', name='ck_conflicts_ordered_pair'),
    sa.ForeignKeyConstraint(['decided_by'], ['users.id'], ),
    sa.ForeignKeyConstraint(['fact_a_id', 'patient_id'], ['facts.id', 'facts.patient_id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['fact_b_id', 'patient_id'], ['facts.id', 'facts.patient_id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('rule', 'fact_a_id', 'fact_b_id')
    )
    op.create_index(op.f('ix_conflicts_fact_a_id'), 'conflicts', ['fact_a_id'], unique=False)
    op.create_index(op.f('ix_conflicts_fact_b_id'), 'conflicts', ['fact_b_id'], unique=False)
    op.create_index('ix_conflicts_patient_status', 'conflicts', ['patient_id', 'status'], unique=False)
    op.create_index('uq_conflicts_single_fact', 'conflicts', ['rule', 'fact_a_id'], unique=True, postgresql_where=sa.text('fact_b_id IS NULL'), sqlite_where=sa.text('fact_b_id IS NULL'))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('uq_conflicts_single_fact', table_name='conflicts', postgresql_where=sa.text('fact_b_id IS NULL'), sqlite_where=sa.text('fact_b_id IS NULL'))
    op.drop_index('ix_conflicts_patient_status', table_name='conflicts')
    op.drop_index(op.f('ix_conflicts_fact_b_id'), table_name='conflicts')
    op.drop_index(op.f('ix_conflicts_fact_a_id'), table_name='conflicts')
    op.drop_table('conflicts')
    op.drop_constraint('facts_id_patient_id_key', 'facts', type_='unique')
