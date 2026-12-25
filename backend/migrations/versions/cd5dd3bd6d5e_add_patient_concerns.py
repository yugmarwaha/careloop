"""add patient concerns

Revision ID: cd5dd3bd6d5e
Revises: c85de212018a
Create Date: 2026-12-05 17:45:36.188867

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'cd5dd3bd6d5e'
down_revision: str | Sequence[str] | None = 'c85de212018a'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema: the `concerns` table, a patient's "Something looks wrong" messages
    and the staff's answers (app/concerns.py)."""
    op.create_table('concerns',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('patient_id', sa.Integer(), nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('fact_id', sa.Integer(), nullable=True),
    sa.Column('message', sa.String(length=1000), nullable=False),
    sa.Column('raised_by', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('status', sa.Enum('open', 'answered', name='concernstatus', native_enum=False, length=32), nullable=False),
    sa.Column('answer', sa.String(length=1000), nullable=True),
    sa.Column('answered_by', sa.Integer(), nullable=True),
    sa.Column('answered_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("(status = 'answered' AND answer IS NOT NULL AND answered_by IS NOT NULL AND answered_at IS NOT NULL) OR (status = 'open' AND answer IS NULL AND answered_by IS NULL AND answered_at IS NULL)", name='ck_concerns_answered'),
    sa.ForeignKeyConstraint(['answered_by'], ['users.id'], ),
    sa.ForeignKeyConstraint(['document_id', 'patient_id'], ['documents.id', 'documents.patient_id'], ),
    sa.ForeignKeyConstraint(['fact_id'], ['facts.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ),
    sa.ForeignKeyConstraint(['raised_by'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_concerns_patient_id_status', 'concerns', ['patient_id', 'status'], unique=False)


def downgrade() -> None:
    """Downgrade schema. The concerns and answers are lost; the audit log keeps that
    each was raised and answered."""
    op.drop_index('ix_concerns_patient_id_status', table_name='concerns')
    op.drop_table('concerns')
