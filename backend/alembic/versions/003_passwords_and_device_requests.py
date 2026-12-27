"""003_pwd_and_device_requests

Revision ID: 003_pwd_and_device_requests
Revises: 002_multi_tenant_saas
Create Date: 2026-12-27 16:00:00.000000

Additive, non-destructive migration:
- Adds `must_change_password` and `password_changed_at` columns to `users`.
- Creates `password_reset_tokens` for single-use, hashed password-reset tokens.
- Creates `device_replacement_requests` for audited student device-replacement workflows.
- Enables PostgreSQL Row-Level Security (RLS) on `device_replacement_requests`.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "003_pwd_and_device_requests"  # <= 32 chars for PostgreSQL alembic_version
down_revision: Union[str, None] = "002_multi_tenant_saas"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"

    # 1. Add mandatory first-login password change columns to users
    user_cols = [c["name"] for c in inspector.get_columns("users")]
    with op.batch_alter_table("users", schema=None) as batch_op:
        if "must_change_password" not in user_cols:
            batch_op.add_column(
                sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.false())
            )
        if "password_changed_at" not in user_cols:
            batch_op.add_column(sa.Column("password_changed_at", sa.DateTime(), nullable=True))

    # 2. Create password_reset_tokens table
    if not inspector.has_table("password_reset_tokens"):
        op.create_table(
            "password_reset_tokens",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("token_hash", sa.String(128), nullable=False, unique=True, index=True),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("used_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("ip_address", sa.String(64), nullable=True),
        )

    # 3. Create device_replacement_requests table
    if not inspector.has_table("device_replacement_requests"):
        op.create_table(
            "device_replacement_requests",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("reason", sa.String(500), nullable=False),
            sa.Column("status", sa.String(32), nullable=False, server_default="PENDING", index=True),
            sa.Column("reviewed_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("review_note", sa.String(500), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("reviewed_at", sa.DateTime(), nullable=True),
        )
        op.create_index(
            "ix_dev_req_inst_status",
            "device_replacement_requests",
            ["institution_id", "status"],
        )

    if is_pg:
        tenant_policy_expr = (
            "(NULLIF(current_setting('app.is_platform_admin', true), '') = 'true' "
            "OR (NULLIF(current_setting('app.current_institution_id', true), '') IS NOT NULL "
            "AND institution_id = NULLIF(current_setting('app.current_institution_id', true), '')::integer))"
        )
        op.execute(sa.text("ALTER TABLE device_replacement_requests ENABLE ROW LEVEL SECURITY"))
        op.execute(sa.text("ALTER TABLE device_replacement_requests FORCE ROW LEVEL SECURITY"))
        op.execute(sa.text("DROP POLICY IF EXISTS tenant_isolation_device_replacement_requests ON device_replacement_requests"))
        op.execute(
            sa.text(
                "CREATE POLICY tenant_isolation_device_replacement_requests ON device_replacement_requests "
                f"USING {tenant_policy_expr} WITH CHECK {tenant_policy_expr}"
            )
        )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"

    if is_pg and inspector.has_table("device_replacement_requests"):
        op.execute(sa.text("DROP POLICY IF EXISTS tenant_isolation_device_replacement_requests ON device_replacement_requests"))
        op.execute(sa.text("ALTER TABLE device_replacement_requests DISABLE ROW LEVEL SECURITY"))

    if inspector.has_table("device_replacement_requests"):
        op.drop_table("device_replacement_requests")

    if inspector.has_table("password_reset_tokens"):
        op.drop_table("password_reset_tokens")

    if inspector.has_table("users"):
        user_cols = [c["name"] for c in inspector.get_columns("users")]
        with op.batch_alter_table("users", schema=None) as batch_op:
            if "password_changed_at" in user_cols:
                batch_op.drop_column("password_changed_at")
            if "must_change_password" in user_cols:
                batch_op.drop_column("must_change_password")
