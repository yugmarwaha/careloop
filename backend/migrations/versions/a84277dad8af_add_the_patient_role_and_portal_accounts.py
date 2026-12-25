"""add the patient role and portal accounts

Revision ID: a84277dad8af
Revises: f4b8d2e61c93
Create Date: 2026-12-05 17:25:44.468543

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'a84277dad8af'
down_revision: str | Sequence[str] | None = 'f4b8d2e61c93'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# PostgreSQL's own default names, written out so downgrade() can drop them.
UNIQUE = "users_patient_id_key"
PATIENT_FK = "users_patient_id_fkey"
CHECK = "ck_users_patient_role"


def upgrade() -> None:
    """Upgrade schema.

    A portal account is a `users` row with role `patient` and `patient_id` set. Roles
    are stored as text, so the new role needs no type change. Every existing user is
    staff or an admin with no `patient_id`, so the check holds for every row."""
    op.add_column('users', sa.Column('patient_id', sa.Integer(), nullable=True))
    op.create_unique_constraint(UNIQUE, 'users', ['patient_id'])
    op.create_foreign_key(PATIENT_FK, 'users', 'patients', ['patient_id'], ['id'])
    op.create_check_constraint(CHECK, 'users', "(role = 'patient') = (patient_id IS NOT NULL)")


def downgrade() -> None:
    """Downgrade schema.

    Refuses while any portal account exists: dropping the column would leave a
    patient user tied to no one, which the app treats as broken. Deactivate is not
    enough either; delete the patient users by hand first if the downgrade is meant."""
    connection = op.get_bind()
    count = connection.scalar(sa.text("SELECT count(*) FROM users WHERE role = 'patient'"))
    if count:
        raise RuntimeError(
            f"{count} portal account(s) exist. Remove them before this downgrade."
        )
    op.drop_constraint(CHECK, 'users', type_='check')
    op.drop_constraint(PATIENT_FK, 'users', type_='foreignkey')
    op.drop_constraint(UNIQUE, 'users', type_='unique')
    op.drop_column('users', 'patient_id')
