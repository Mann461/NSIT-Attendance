"""004_class_cr_role

Revision ID: 004_class_cr_role
Revises: 003_pwd_and_device_requests
Create Date: 2026-12-29 01:20:00.000000

Additive migration:
- Adds `cr_class_id` column to `institution_memberships` for class-scoped CR accounts.
- Extends `ck_membership_valid_role` check constraint to permit `CLASS_CR`.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "004_class_cr_role"
down_revision: Union[str, None] = "003_pwd_and_device_requests"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"

    cols = [c["name"] for c in inspector.get_columns("institution_memberships")]

    if is_pg:
        if "cr_class_id" not in cols:
            op.add_column(
                "institution_memberships",
                sa.Column("cr_class_id", sa.Integer(), sa.ForeignKey("classes.id", ondelete="SET NULL"), nullable=True),
            )
            op.create_index("ix_institution_memberships_cr_class_id", "institution_memberships", ["cr_class_id"])

        op.execute(sa.text("ALTER TABLE institution_memberships DROP CONSTRAINT IF EXISTS ck_membership_valid_role"))
        op.execute(
            sa.text(
                "ALTER TABLE institution_memberships ADD CONSTRAINT ck_membership_valid_role "
                "CHECK (role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT', 'CLASS_CR'))"
            )
        )
    else:
        with op.batch_alter_table("institution_memberships", schema=None) as batch_op:
            if "cr_class_id" not in cols:
                batch_op.add_column(
                    sa.Column("cr_class_id", sa.Integer(), nullable=True)
                )
            try:
                batch_op.drop_constraint("ck_membership_valid_role", type_="check")
            except Exception:
                pass
            batch_op.create_check_constraint(
                "ck_membership_valid_role",
                "role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT', 'CLASS_CR')",
            )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"
    cols = [c["name"] for c in inspector.get_columns("institution_memberships")]

    if is_pg:
        op.execute(sa.text("ALTER TABLE institution_memberships DROP CONSTRAINT IF EXISTS ck_membership_valid_role"))
        op.execute(
            sa.text(
                "ALTER TABLE institution_memberships ADD CONSTRAINT ck_membership_valid_role "
                "CHECK (role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT'))"
            )
        )
        if "cr_class_id" in cols:
            op.drop_index("ix_institution_memberships_cr_class_id", table_name="institution_memberships")
            op.drop_column("institution_memberships", "cr_class_id")
    else:
        with op.batch_alter_table("institution_memberships", schema=None) as batch_op:
            try:
                batch_op.drop_constraint("ck_membership_valid_role", type_="check")
            except Exception:
                pass
            batch_op.create_check_constraint(
                "ck_membership_valid_role",
                "role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT')",
            )
            if "cr_class_id" in cols:
                batch_op.drop_column("cr_class_id")
