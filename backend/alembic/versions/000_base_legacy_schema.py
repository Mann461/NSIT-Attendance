"""000_base_legacy

Revision ID: 000_base_legacy
Revises:
Create Date: 2026-10-01 00:00:00.000000

Creates the foundational SmartAttend schema tables idempotently when initializing
a fresh database from scratch before applying 001_trusted_device and 002_multi_tenant_saas.
If tables already exist (legacy DB created before Alembic), skips creating them.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "000_base_legacy"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)

    if not inspector.has_table("users"):
        op.create_table(
            "users",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("email", sa.String(), nullable=False, unique=True, index=True),
            sa.Column("password_hash", sa.String(), nullable=False),
            sa.Column("full_name", sa.String(), nullable=False),
            sa.Column("role", sa.String(), nullable=False, server_default="STUDENT"),
            sa.Column("is_active", sa.Boolean(), nullable=True, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(), nullable=True, server_default=sa.func.now()),
        )

    if not inspector.has_table("classes"):
        op.create_table(
            "classes",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("code", sa.String(), nullable=False, unique=True),
            sa.Column("semester", sa.String(), nullable=False),
            sa.Column("room_no", sa.String(), nullable=False),
            sa.Column("academic_year", sa.String(), nullable=False),
            sa.Column("term_start", sa.Date(), nullable=False),
            sa.Column("term_end", sa.Date(), nullable=False),
        )

    if not inspector.has_table("students"):
        op.create_table(
            "students",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), unique=True, nullable=False),
            sa.Column("enrollment_no", sa.String(), unique=True, index=True, nullable=False),
            sa.Column("roll_no", sa.String(), nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("classes.id"), nullable=False),
            sa.Column("semester", sa.String(), nullable=False),
            sa.Column("branch", sa.String(), nullable=False),
        )

    if not inspector.has_table("faculty"):
        op.create_table(
            "faculty",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), unique=True, nullable=False),
            sa.Column("employee_code", sa.String(), unique=True, nullable=False),
            sa.Column("department", sa.String(), nullable=False),
            sa.Column("abbreviation", sa.String(), nullable=True),
        )

    if not inspector.has_table("subjects"):
        op.create_table(
            "subjects",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("code", sa.String(), unique=True, index=True, nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("credits", sa.Integer(), nullable=True, server_default="3"),
            sa.Column("subject_type", sa.String(), nullable=True, server_default="THEORY"),
        )

    if not inspector.has_table("timetable_entries"):
        op.create_table(
            "timetable_entries",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("classes.id"), nullable=False),
            sa.Column("subject_id", sa.Integer(), sa.ForeignKey("subjects.id"), nullable=False),
            sa.Column("faculty_id", sa.Integer(), sa.ForeignKey("faculty.id"), nullable=False),
            sa.Column("day_of_week", sa.Integer(), nullable=False),
            sa.Column("start_time", sa.Time(), nullable=False),
            sa.Column("end_time", sa.Time(), nullable=False),
            sa.Column("room", sa.String(), nullable=False),
            sa.Column("effective_from", sa.Date(), nullable=False),
            sa.Column("effective_until", sa.Date(), nullable=False),
        )

    if not inspector.has_table("scheduled_lectures"):
        op.create_table(
            "scheduled_lectures",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("timetable_id", sa.Integer(), sa.ForeignKey("timetable_entries.id"), nullable=False),
            sa.Column("date", sa.Date(), nullable=False, index=True),
            sa.Column("scheduled_start", sa.Time(), nullable=False),
            sa.Column("scheduled_end", sa.Time(), nullable=False),
            sa.Column("lecture_number", sa.Integer(), nullable=True, server_default="1"),
            sa.Column("status", sa.String(), nullable=True, server_default="SCHEDULED"),
            sa.Column("cancel_reason", sa.String(), nullable=True),
            sa.Column("rescheduled_date", sa.Date(), nullable=True),
            sa.Column("rescheduled_start", sa.Time(), nullable=True),
            sa.Column("rescheduled_end", sa.Time(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=True, server_default=sa.func.now()),
        )

    if not inspector.has_table("attendance_sessions"):
        op.create_table(
            "attendance_sessions",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("scheduled_lecture_id", sa.Integer(), sa.ForeignKey("scheduled_lectures.id"), unique=True, nullable=False),
            sa.Column("token", sa.String(), unique=True, index=True, nullable=False),
            sa.Column("status", sa.String(), nullable=True, server_default="ACTIVE"),
            sa.Column("opened_at", sa.DateTime(), nullable=True, server_default=sa.func.now()),
            sa.Column("closed_at", sa.DateTime(), nullable=True),
            sa.Column("duration_minutes", sa.Integer(), nullable=True, server_default="5"),
        )

    if not inspector.has_table("devices"):
        op.create_table(
            "devices",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("device_token", sa.String(), unique=True, index=True, nullable=False),
            sa.Column("user_agent", sa.Text(), nullable=True),
            sa.Column("first_used_at", sa.DateTime(), nullable=True, server_default=sa.func.now()),
        )

    if not inspector.has_table("attendance_records"):
        op.create_table(
            "attendance_records",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("session_id", sa.Integer(), sa.ForeignKey("attendance_sessions.id"), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("students.id"), nullable=False),
            sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id"), nullable=True),
            sa.Column("timestamp", sa.DateTime(), nullable=True, server_default=sa.func.now()),
            sa.Column("status", sa.String(), nullable=True, server_default="PRESENT"),
            sa.Column("source", sa.String(), nullable=True, server_default="QR_SCAN"),
            sa.Column("remarks", sa.String(), nullable=True),
            sa.UniqueConstraint("session_id", "student_id", name="uq_session_student"),
            sa.UniqueConstraint("session_id", "device_id", name="uq_session_device"),
        )

    if not inspector.has_table("audit_logs"):
        op.create_table(
            "audit_logs",
            sa.Column("id", sa.Integer(), primary_key=True, index=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("action", sa.String(), nullable=False),
            sa.Column("entity", sa.String(), nullable=False),
            sa.Column("entity_id", sa.String(), nullable=True),
            sa.Column("details", sa.Text(), nullable=True),
            sa.Column("ip_address", sa.String(), nullable=True),
            sa.Column("timestamp", sa.DateTime(), nullable=True, server_default=sa.func.now()),
        )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    for tbl in (
        "audit_logs",
        "attendance_records",
        "devices",
        "attendance_sessions",
        "scheduled_lectures",
        "timetable_entries",
        "subjects",
        "faculty",
        "students",
        "classes",
        "users",
    ):
        if inspector.has_table(tbl):
            op.drop_table(tbl)
