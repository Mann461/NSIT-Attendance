"""002_multi_tenant_saas

Revision ID: 002_multi_tenant_saas
Revises: 001_trusted_device
Create Date: 2026-12-04 17:45:00.000000

Migration Details:
- Creates multi-tenant SaaS tables: institutions, institution_settings,
  institution_memberships, institution_invites, usage_metrics,
  bulk_import_jobs, user_sessions, session_presence_windows.
- Extends users with is_platform_admin and email_verified.
- Creates NSIT-IFSCS as the first ACTIVE institution and backfills all
  existing academic, device, session, attendance, and audit records.
- Creates InstitutionMembership rows for all existing users preserving roles.
- Converts global uniqueness constraints on classes, students, faculty, and
  subjects into institution-scoped composite unique constraints.
- Adds tenant-aware indexes and foreign keys while preserving all attendance history.
- Enables PostgreSQL Row-Level Security (RLS) policies on tenant-owned tables.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "002_multi_tenant_saas"
down_revision: Union[str, None] = "001_trusted_device"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SQLITE_NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

TENANT_REQUIRED_TABLES = [
    "classes",
    "students",
    "faculty",
    "subjects",
    "timetable_entries",
    "scheduled_lectures",
    "attendance_sessions",
    "devices",
    "device_reset_logs",
    "attendance_records",
]

RLS_TABLES = [
    "institution_settings",
    "institution_memberships",
    "institution_invites",
    "usage_metrics",
    "bulk_import_jobs",
    "classes",
    "students",
    "faculty",
    "subjects",
    "timetable_entries",
    "scheduled_lectures",
    "attendance_sessions",
    "session_presence_windows",
    "devices",
    "device_reset_logs",
    "attendance_records",
    "audit_logs",
]


def _drop_single_col_uniques(conn, inspector, table_name: str, target_cols: set[str]):
    """Drop existing single-column unique constraints and unique indexes on target_cols."""
    uqs = inspector.get_unique_constraints(table_name)
    idxs = inspector.get_indexes(table_name)

    uq_names_to_drop = []
    for uq in uqs:
        cols = uq.get("column_names") or []
        if len(cols) == 1 and cols[0] in target_cols:
            name = uq.get("name")
            if not name and conn.dialect.name == "sqlite":
                name = f"uq_{table_name}_{cols[0]}"
            if name and name not in uq_names_to_drop:
                uq_names_to_drop.append(name)

    uq_names_set = set(uq_names_to_drop)
    idx_names_to_drop = []
    for idx in idxs:
        cols = idx.get("column_names") or []
        if idx.get("unique") and len(cols) == 1 and cols[0] in target_cols:
            name = idx.get("name")
            if (
                name
                and not name.startswith("sqlite_autoindex_")
                and name not in uq_names_set
                and name not in idx_names_to_drop
            ):
                idx_names_to_drop.append(name)

    if conn.dialect.name == "postgresql":
        for uq_name in uq_names_to_drop:
            op.execute(sa.text(f'ALTER TABLE "{table_name}" DROP CONSTRAINT IF EXISTS "{uq_name}"'))
        for idx_name in idx_names_to_drop:
            op.execute(sa.text(f'DROP INDEX IF EXISTS "{idx_name}"'))
    elif uq_names_to_drop or idx_names_to_drop:
        batch_kwargs = {"schema": None}
        if conn.dialect.name == "sqlite":
            batch_kwargs["naming_convention"] = SQLITE_NAMING_CONVENTION
            batch_kwargs["recreate"] = "always"
        with op.batch_alter_table(table_name, **batch_kwargs) as batch_op:
            for uq_name in uq_names_to_drop:
                batch_op.drop_constraint(uq_name, type_="unique")
            for idx_name in idx_names_to_drop:
                batch_op.drop_index(idx_name)


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"

    # 1. Create institutions & SaaS tables
    if not inspector.has_table("institutions"):
        op.create_table(
            "institutions",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("slug", sa.String(100), nullable=False, unique=True, index=True),
            sa.Column("official_email", sa.String(255), nullable=False, index=True),
            sa.Column("email_domain", sa.String(255), nullable=True, index=True),
            sa.Column("institution_type", sa.String(50), nullable=False, server_default="INSTITUTE"),
            sa.Column("website", sa.String(512), nullable=True),
            sa.Column("contact_person", sa.String(255), nullable=True),
            sa.Column("contact_phone", sa.String(50), nullable=True),
            sa.Column("contact_info", sa.Text(), nullable=True),
            sa.Column("logo_url", sa.String(512), nullable=True),
            sa.Column("status", sa.String(32), nullable=False, server_default="PENDING", index=True),
            sa.Column("approved_at", sa.DateTime(), nullable=True),
            sa.Column("approved_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        )

    if not inspector.has_table("institution_settings"):
        op.create_table(
            "institution_settings",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, unique=True, index=True),
            sa.Column("academic_year", sa.String(32), nullable=False, server_default="2026-27"),
            sa.Column("timezone", sa.String(64), nullable=False, server_default="Asia/Kolkata"),
            sa.Column("primary_color", sa.String(32), nullable=False, server_default="#2563eb"),
            sa.Column("accent_color", sa.String(32), nullable=False, server_default="#4f46e5"),
            sa.Column("min_attendance_threshold", sa.Integer(), nullable=False, server_default="75"),
            sa.Column("qr_rotation_seconds", sa.Integer(), nullable=False, server_default="15"),
            sa.Column("default_session_duration_minutes", sa.Integer(), nullable=False, server_default="5"),
            sa.Column("require_presence_code", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("allow_faculty_device_reset", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        )

    if not inspector.has_table("institution_memberships"):
        op.create_table(
            "institution_memberships",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("role", sa.String(50), nullable=False),
            sa.Column("status", sa.String(32), nullable=False, server_default="ACTIVE"),
            sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("invited_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("joined_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("suspended_at", sa.DateTime(), nullable=True),
            sa.UniqueConstraint("user_id", "institution_id", name="uq_user_institution_membership"),
            sa.CheckConstraint("role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT')", name="ck_membership_valid_role"),
        )
        op.create_index("ix_membership_inst_role_status", "institution_memberships", ["institution_id", "role", "status"])

    if not inspector.has_table("institution_invites"):
        op.create_table(
            "institution_invites",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("email", sa.String(255), nullable=False, index=True),
            sa.Column("full_name", sa.String(255), nullable=True),
            sa.Column("role", sa.String(50), nullable=False),
            sa.Column("token_hash", sa.String(128), nullable=False, unique=True, index=True),
            sa.Column("status", sa.String(32), nullable=False, server_default="PENDING", index=True),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.Column("invited_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("accepted_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("accepted_at", sa.DateTime(), nullable=True),
            sa.Column("revoked_at", sa.DateTime(), nullable=True),
            sa.Column("revoked_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.CheckConstraint("role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT')", name="ck_invite_no_platform_admin"),
        )
        op.create_index("ix_invite_inst_email_status", "institution_invites", ["institution_id", "email", "status"])

    if not inspector.has_table("usage_metrics"):
        op.create_table(
            "usage_metrics",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("metric_date", sa.Date(), nullable=False),
            sa.Column("total_students", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("total_faculty", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("total_classes", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("sessions_conducted", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("attendance_marks_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("active_devices_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("institution_id", "metric_date", name="uq_usage_metrics_inst_date"),
        )

    if not inspector.has_table("bulk_import_jobs"):
        op.create_table(
            "bulk_import_jobs",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("uploaded_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("import_type", sa.String(32), nullable=False),
            sa.Column("filename", sa.String(255), nullable=False),
            sa.Column("file_hash", sa.String(128), nullable=True, index=True),
            sa.Column("status", sa.String(32), nullable=False, server_default="PENDING"),
            sa.Column("total_rows", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("success_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("skipped_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("error_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("errors_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("completed_at", sa.DateTime(), nullable=True),
        )

    if not inspector.has_table("user_sessions"):
        op.create_table(
            "user_sessions",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True, index=True),
            sa.Column("jti", sa.String(128), nullable=False, unique=True, index=True),
            sa.Column("refresh_token_hash", sa.String(128), nullable=True, unique=True, index=True),
            sa.Column("revoked_at", sa.DateTime(), nullable=True),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("ip_address", sa.String(64), nullable=True),
            sa.Column("user_agent", sa.Text(), nullable=True),
        )

    if not inspector.has_table("session_presence_windows"):
        op.create_table(
            "session_presence_windows",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("institution_id", sa.Integer(), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("session_id", sa.Integer(), sa.ForeignKey("attendance_sessions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("window_index", sa.Integer(), nullable=False),
            sa.Column("presence_code", sa.String(16), nullable=False),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("session_id", "window_index", name="uq_session_window_index"),
        )
        op.create_index("ix_spw_inst_sess_win", "session_presence_windows", ["institution_id", "session_id", "window_index"])

    # 2. Update users table
    user_cols = [c["name"] for c in inspector.get_columns("users")]
    with op.batch_alter_table("users", schema=None) as batch_op:
        if "is_platform_admin" not in user_cols:
            batch_op.add_column(sa.Column("is_platform_admin", sa.Boolean(), nullable=False, server_default=sa.false()))
        if "email_verified" not in user_cols:
            batch_op.add_column(sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.true()))

    # 3. Ensure NSIT-IFSCS is created as the first institution
    existing_nsit = conn.execute(
        sa.text("SELECT id FROM institutions WHERE slug = 'nsit-ifscs'")
    ).fetchone()
    if not existing_nsit:
        conn.execute(
            sa.text(
                "INSERT INTO institutions "
                "(name, slug, official_email, email_domain, institution_type, contact_person, status, approved_at) "
                "VALUES (:name, :slug, :email, :domain, :itype, :cp, 'ACTIVE', CURRENT_TIMESTAMP)"
            ),
            {
                "name": "NSIT - Institute of Forensic Sciences & Cyber Security",
                "slug": "nsit-ifscs",
                "email": "admin@nsit.ac.in",
                "domain": "nsit.ac.in",
                "itype": "INSTITUTE",
                "cp": "System Administrator",
            },
        )
        existing_nsit = conn.execute(
            sa.text("SELECT id FROM institutions WHERE slug = 'nsit-ifscs'")
        ).fetchone()
    nsit_id = int(existing_nsit[0])

    existing_settings = conn.execute(
        sa.text("SELECT id FROM institution_settings WHERE institution_id = :iid"),
        {"iid": nsit_id},
    ).fetchone()
    if not existing_settings:
        conn.execute(
            sa.text(
                "INSERT INTO institution_settings "
                "(institution_id, academic_year, timezone, primary_color, accent_color, min_attendance_threshold, qr_rotation_seconds, default_session_duration_minutes) "
                "VALUES (:iid, '2026-27', 'Asia/Kolkata', '#2563eb', '#4f46e5', 75, 15, 5)"
            ),
            {"iid": nsit_id},
        )

    # 4. Add institution_id to existing tenant tables & backfill to NSIT-IFSCS
    for tbl in TENANT_REQUIRED_TABLES:
        cols = [c["name"] for c in inspector.get_columns(tbl)]
        if "institution_id" not in cols:
            with op.batch_alter_table(tbl, schema=None) as batch_op:
                batch_op.add_column(sa.Column("institution_id", sa.Integer(), nullable=True))
                if tbl == "classes" and "department" not in cols:
                    batch_op.add_column(sa.Column("department", sa.String(), nullable=True))

        conn.execute(
            sa.text(f"UPDATE {tbl} SET institution_id = :iid WHERE institution_id IS NULL"),
            {"iid": nsit_id},
        )

        # Enforce NOT NULL + FK + index
        fks = inspector.get_foreign_keys(tbl)
        has_inst_fk = any(fk.get("referred_table") == "institutions" for fk in fks)
        idxs = [i["name"] for i in inspector.get_indexes(tbl)]
        idx_name = f"ix_{tbl}_institution_id"
        with op.batch_alter_table(tbl, schema=None) as batch_op:
            batch_op.alter_column("institution_id", existing_type=sa.Integer(), nullable=False)
            if not has_inst_fk:
                batch_op.create_foreign_key(
                    f"fk_{tbl}_institution_id",
                    "institutions",
                    ["institution_id"],
                    ["id"],
                    ondelete="CASCADE",
                )
            if idx_name not in idxs:
                batch_op.create_index(idx_name, ["institution_id"])

    # Add institution_id (nullable) to audit_logs
    audit_cols = [c["name"] for c in inspector.get_columns("audit_logs")]
    if "institution_id" not in audit_cols:
        with op.batch_alter_table("audit_logs", schema=None) as batch_op:
            batch_op.add_column(sa.Column("institution_id", sa.Integer(), nullable=True))
    conn.execute(
        sa.text("UPDATE audit_logs SET institution_id = :iid WHERE institution_id IS NULL"),
        {"iid": nsit_id},
    )
    audit_fks = inspector.get_foreign_keys("audit_logs")
    audit_idxs = [i["name"] for i in inspector.get_indexes("audit_logs")]
    with op.batch_alter_table("audit_logs", schema=None) as batch_op:
        if not any(fk.get("referred_table") == "institutions" for fk in audit_fks):
            batch_op.create_foreign_key(
                "fk_audit_logs_institution_id",
                "institutions",
                ["institution_id"],
                ["id"],
                ondelete="SET NULL",
            )
        if "ix_audit_logs_institution_id" not in audit_idxs:
            batch_op.create_index("ix_audit_logs_institution_id", ["institution_id"])
        if "ix_audit_inst_ts" not in audit_idxs:
            batch_op.create_index("ix_audit_inst_ts", ["institution_id", "timestamp"])

    # 5. Create memberships for all existing users
    users = conn.execute(sa.text("SELECT id, role FROM users")).fetchall()
    for uid, legacy_role in users:
        role_upper = (legacy_role or "STUDENT").upper()
        if role_upper in ("ADMIN", "INSTITUTION_ADMIN", "PLATFORM_ADMIN"):
            m_role = "INSTITUTION_ADMIN"
        elif role_upper == "FACULTY":
            m_role = "FACULTY"
        else:
            m_role = "STUDENT"

        exists_m = conn.execute(
            sa.text(
                "SELECT id FROM institution_memberships WHERE user_id = :uid AND institution_id = :iid"
            ),
            {"uid": uid, "iid": nsit_id},
        ).fetchone()
        if not exists_m:
            conn.execute(
                sa.text(
                    "INSERT INTO institution_memberships (user_id, institution_id, role, status, is_default) "
                    "VALUES (:uid, :iid, :role, 'ACTIVE', :is_def)"
                ),
                {"uid": uid, "iid": nsit_id, "role": m_role, "is_def": True},
            )

    # 6. Convert academic uniqueness constraints to institution-scoped constraints
    # Classes
    _drop_single_col_uniques(conn, inspector, "classes", {"code"})
    cls_uqs = {u["name"] for u in inspector.get_unique_constraints("classes")}
    cls_idxs = {i["name"] for i in inspector.get_indexes("classes")}
    with op.batch_alter_table("classes", schema=None) as batch_op:
        if "uq_class_inst_code" not in cls_uqs:
            batch_op.create_unique_constraint("uq_class_inst_code", ["institution_id", "code"])
        if "ix_classes_inst_code" not in cls_idxs:
            batch_op.create_index("ix_classes_inst_code", ["institution_id", "code"])

    # Students
    _drop_single_col_uniques(conn, inspector, "students", {"user_id", "enrollment_no"})
    stu_uqs = {u["name"] for u in inspector.get_unique_constraints("students")}
    stu_idxs = {i["name"] for i in inspector.get_indexes("students")}
    with op.batch_alter_table("students", schema=None) as batch_op:
        if "uq_student_inst_user" not in stu_uqs:
            batch_op.create_unique_constraint("uq_student_inst_user", ["institution_id", "user_id"])
        if "uq_student_inst_enrollment" not in stu_uqs:
            batch_op.create_unique_constraint("uq_student_inst_enrollment", ["institution_id", "enrollment_no"])
        if "ix_students_inst_class" not in stu_idxs:
            batch_op.create_index("ix_students_inst_class", ["institution_id", "class_id"])
        if "ix_students_user_id" not in stu_idxs:
            batch_op.create_index("ix_students_user_id", ["user_id"])
        if "ix_students_enrollment_no" not in stu_idxs:
            batch_op.create_index("ix_students_enrollment_no", ["enrollment_no"])

    # Faculty
    _drop_single_col_uniques(conn, inspector, "faculty", {"user_id", "employee_code"})
    fac_uqs = {u["name"] for u in inspector.get_unique_constraints("faculty")}
    fac_idxs = {i["name"] for i in inspector.get_indexes("faculty")}
    with op.batch_alter_table("faculty", schema=None) as batch_op:
        if "uq_faculty_inst_user" not in fac_uqs:
            batch_op.create_unique_constraint("uq_faculty_inst_user", ["institution_id", "user_id"])
        if "uq_faculty_inst_emp_code" not in fac_uqs:
            batch_op.create_unique_constraint("uq_faculty_inst_emp_code", ["institution_id", "employee_code"])
        if "ix_faculty_inst_dept" not in fac_idxs:
            batch_op.create_index("ix_faculty_inst_dept", ["institution_id", "department"])
        if "ix_faculty_user_id" not in fac_idxs:
            batch_op.create_index("ix_faculty_user_id", ["user_id"])

    # Subjects
    _drop_single_col_uniques(conn, inspector, "subjects", {"code"})
    sub_uqs = {u["name"] for u in inspector.get_unique_constraints("subjects")}
    sub_idxs = {i["name"] for i in inspector.get_indexes("subjects")}
    with op.batch_alter_table("subjects", schema=None) as batch_op:
        if "uq_subject_inst_code" not in sub_uqs:
            batch_op.create_unique_constraint("uq_subject_inst_code", ["institution_id", "code"])
        if "ix_subjects_inst_code" not in sub_idxs:
            batch_op.create_index("ix_subjects_inst_code", ["institution_id", "code"])
        if "ix_subjects_code" not in sub_idxs:
            batch_op.create_index("ix_subjects_code", ["code"])

    # Composite tenant indexes on remaining tables
    for tbl, idx_name, cols in [
        ("timetable_entries", "ix_tt_inst_class_day", ["institution_id", "class_id", "day_of_week"]),
        ("scheduled_lectures", "ix_lec_inst_date", ["institution_id", "date"]),
        ("attendance_sessions", "ix_sess_inst_status", ["institution_id", "status"]),
        ("devices", "ix_devices_inst_student_status", ["institution_id", "student_id", "status"]),
        ("attendance_records", "ix_att_rec_inst_sess", ["institution_id", "session_id"]),
    ]:
        existing = {i["name"] for i in inspector.get_indexes(tbl)}
        if idx_name not in existing:
            op.create_index(idx_name, tbl, cols)

    # 7. Verification checks (no NULL institution_id in academic tables)
    for tbl in TENANT_REQUIRED_TABLES:
        null_cnt = conn.execute(
            sa.text(f"SELECT COUNT(*) FROM {tbl} WHERE institution_id IS NULL")
        ).fetchone()[0]
        if null_cnt != 0:
            raise RuntimeError(f"Migration verification failed: {tbl} has {null_cnt} NULL institution_id rows")

    # 8. Enable PostgreSQL Row-Level Security (RLS)
    if is_pg:
        tenant_policy_expr = (
            "(NULLIF(current_setting('app.is_platform_admin', true), '') = 'true' "
            "OR (NULLIF(current_setting('app.current_institution_id', true), '') IS NOT NULL "
            "AND institution_id = NULLIF(current_setting('app.current_institution_id', true), '')::integer))"
        )
        for tbl in RLS_TABLES:
            op.execute(sa.text(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY"))
            op.execute(sa.text(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY"))
            op.execute(sa.text(f"DROP POLICY IF EXISTS tenant_isolation_{tbl} ON {tbl}"))
            op.execute(
                sa.text(
                    f"CREATE POLICY tenant_isolation_{tbl} ON {tbl} "
                    f"USING {tenant_policy_expr} WITH CHECK {tenant_policy_expr}"
                )
            )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    is_pg = conn.dialect.name == "postgresql"

    if is_pg:
        for tbl in reversed(RLS_TABLES):
            if inspector.has_table(tbl):
                op.execute(sa.text(f"DROP POLICY IF EXISTS tenant_isolation_{tbl} ON {tbl}"))
                op.execute(sa.text(f"ALTER TABLE {tbl} DISABLE ROW LEVEL SECURITY"))

    for tbl, idx_name in [
        ("attendance_records", "ix_att_rec_inst_sess"),
        ("devices", "ix_devices_inst_student_status"),
        ("attendance_sessions", "ix_sess_inst_status"),
        ("scheduled_lectures", "ix_lec_inst_date"),
        ("timetable_entries", "ix_tt_inst_class_day"),
    ]:
        if inspector.has_table(tbl):
            existing = {i["name"] for i in inspector.get_indexes(tbl)}
            if idx_name in existing:
                op.drop_index(idx_name, table_name=tbl)

    # Revert scoped uniques back to legacy single-col uniques
    if inspector.has_table("subjects"):
        with op.batch_alter_table("subjects", schema=None) as batch_op:
            for idx in ("ix_subjects_inst_code", "ix_subjects_code"):
                if idx in {i["name"] for i in inspector.get_indexes("subjects")}:
                    batch_op.drop_index(idx)
            if "uq_subject_inst_code" in {u["name"] for u in inspector.get_unique_constraints("subjects")}:
                batch_op.drop_constraint("uq_subject_inst_code", type_="unique")
            batch_op.create_index("ix_subjects_code", ["code"], unique=True)

    if inspector.has_table("faculty"):
        with op.batch_alter_table("faculty", schema=None) as batch_op:
            for idx in ("ix_faculty_inst_dept", "ix_faculty_user_id"):
                if idx in {i["name"] for i in inspector.get_indexes("faculty")}:
                    batch_op.drop_index(idx)
            for uq in ("uq_faculty_inst_user", "uq_faculty_inst_emp_code"):
                if uq in {u["name"] for u in inspector.get_unique_constraints("faculty")}:
                    batch_op.drop_constraint(uq, type_="unique")
            batch_op.create_unique_constraint("uq_faculty_user_id", ["user_id"])
            batch_op.create_unique_constraint("uq_faculty_employee_code", ["employee_code"])

    if inspector.has_table("students"):
        with op.batch_alter_table("students", schema=None) as batch_op:
            for idx in ("ix_students_inst_class", "ix_students_user_id", "ix_students_enrollment_no"):
                if idx in {i["name"] for i in inspector.get_indexes("students")}:
                    batch_op.drop_index(idx)
            for uq in ("uq_student_inst_user", "uq_student_inst_enrollment"):
                if uq in {u["name"] for u in inspector.get_unique_constraints("students")}:
                    batch_op.drop_constraint(uq, type_="unique")
            batch_op.create_unique_constraint("uq_students_user_id", ["user_id"])
            batch_op.create_index("ix_students_enrollment_no", ["enrollment_no"], unique=True)

    if inspector.has_table("classes"):
        with op.batch_alter_table("classes", schema=None) as batch_op:
            if "ix_classes_inst_code" in {i["name"] for i in inspector.get_indexes("classes")}:
                batch_op.drop_index("ix_classes_inst_code")
            if "uq_class_inst_code" in {u["name"] for u in inspector.get_unique_constraints("classes")}:
                batch_op.drop_constraint("uq_class_inst_code", type_="unique")
            if "department" in [c["name"] for c in inspector.get_columns("classes")]:
                batch_op.drop_column("department")

    if inspector.has_table("audit_logs"):
        cols = [c["name"] for c in inspector.get_columns("audit_logs")]
        if "institution_id" in cols:
            with op.batch_alter_table("audit_logs", schema=None) as batch_op:
                for idx in ("ix_audit_inst_ts", "ix_audit_logs_institution_id"):
                    if idx in {i["name"] for i in inspector.get_indexes("audit_logs")}:
                        batch_op.drop_index(idx)
                batch_op.drop_column("institution_id")

    for tbl in reversed(TENANT_REQUIRED_TABLES):
        if inspector.has_table(tbl):
            cols = [c["name"] for c in inspector.get_columns(tbl)]
            if "institution_id" in cols:
                with op.batch_alter_table(tbl, schema=None) as batch_op:
                    idx_name = f"ix_{tbl}_institution_id"
                    if idx_name in {i["name"] for i in inspector.get_indexes(tbl)}:
                        batch_op.drop_index(idx_name)
                    batch_op.drop_column("institution_id")

    if inspector.has_table("users"):
        ucols = [c["name"] for c in inspector.get_columns("users")]
        with op.batch_alter_table("users", schema=None) as batch_op:
            if "email_verified" in ucols:
                batch_op.drop_column("email_verified")
            if "is_platform_admin" in ucols:
                batch_op.drop_column("is_platform_admin")

    for tbl in [
        "session_presence_windows",
        "user_sessions",
        "bulk_import_jobs",
        "usage_metrics",
        "institution_invites",
        "institution_memberships",
        "institution_settings",
        "institutions",
    ]:
        if inspector.has_table(tbl):
            op.drop_table(tbl)
