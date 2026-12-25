"""add document_chunks table, and the pgvector extension it needs

Revision ID: 45ff281b8205
Revises: c41e7a2f9d10
Create Date: 2026-11-28 20:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import VECTOR

# revision identifiers, used by Alembic.
revision: str = '45ff281b8205'
down_revision: str | Sequence[str] | None = 'c41e7a2f9d10'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    # The pgvector/pgvector image ships the extension; a database must still turn it on.
    op.execute('CREATE EXTENSION IF NOT EXISTS vector')
    op.create_table('document_chunks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('patient_id', sa.Integer(), nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('page', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    # 768 is app.model_client.EMBEDDING_DIMENSIONS when this migration was written.
    sa.Column('embedding', VECTOR(768), nullable=False),
    sa.ForeignKeyConstraint(['document_id', 'page'], ['document_pages.document_id', 'document_pages.page'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['document_id', 'patient_id'], ['documents.id', 'documents.patient_id'], ),
    sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('document_id', 'page', 'position')
    )
    op.create_index(op.f('ix_document_chunks_patient_id'), 'document_chunks', ['patient_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_document_chunks_patient_id'), table_name='document_chunks')
    op.drop_table('document_chunks')
    op.execute('DROP EXTENSION IF EXISTS vector')
