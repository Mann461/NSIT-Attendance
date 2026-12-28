import enum
import datetime
from sqlalchemy import (
    Column, Integer, String, Boolean, DateTime, Date, Time, Enum, ForeignKey,
    UniqueConstraint, CheckConstraint, Text, Index, text
)
from sqlalchemy.orm import relationship
from app.database import Base, utc_now


class UserRole(str, enum.Enum):
    STUDENT = "STUDENT"
    FACULTY = "FACULTY"
    ADMIN = "ADMIN"  # Legacy alias for INSTITUTION_ADMIN
    INSTITUTION_ADMIN = "INSTITUTION_ADMIN"
    PLATFORM_ADMIN = "PLATFORM_ADMIN"
    CLASS_CR = "CLASS_CR"


class InstitutionStatus(str, enum.Enum):
    PENDING = "PENDING"
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"


class InstitutionType(str, enum.Enum):
    COLLEGE = "COLLEGE"
    UNIVERSITY = "UNIVERSITY"
    INSTITUTE = "INSTITUTE"
    SCHOOL = "SCHOOL"
    OTHER = "OTHER"


class MembershipRole(str, enum.Enum):
    INSTITUTION_ADMIN = "INSTITUTION_ADMIN"
    FACULTY = "FACULTY"
    STUDENT = "STUDENT"
    CLASS_CR = "CLASS_CR"


class MembershipStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"


class InviteStatus(str, enum.Enum):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    REVOKED = "REVOKED"
    EXPIRED = "EXPIRED"


class BulkImportStatus(str, enum.Enum):
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class LectureStatus(str, enum.Enum):
    SCHEDULED = "SCHEDULED"
    CONFIRMED = "CONFIRMED"
    ACTIVE = "ACTIVE"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    RESCHEDULED = "RESCHEDULED"


class SessionStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    CLOSED = "CLOSED"
    EXPIRED = "EXPIRED"


class AttendanceStatus(str, enum.Enum):
    PRESENT = "PRESENT"
    ABSENT = "ABSENT"


class AttendanceSource(str, enum.Enum):
    QR_SCAN = "QR_SCAN"
    MANUAL_FACULTY = "MANUAL_FACULTY"


class DeviceStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    REVOKED = "REVOKED"
    LEGACY_UNCLAIMED = "LEGACY_UNCLAIMED"


class SubjectType(str, enum.Enum):
    THEORY = "THEORY"
    LABORATORY = "LABORATORY"


class Institution(Base):
    __tablename__ = "institutions"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    slug = Column(String(100), unique=True, index=True, nullable=False)
    official_email = Column(String(255), nullable=False, index=True)
    email_domain = Column(String(255), nullable=True, index=True)
    institution_type = Column(String(50), nullable=False, default=InstitutionType.INSTITUTE.value)
    website = Column(String(512), nullable=True)
    contact_person = Column(String(255), nullable=True)
    contact_phone = Column(String(50), nullable=True)
    contact_info = Column(Text, nullable=True)
    logo_url = Column(String(512), nullable=True)
    status = Column(String(32), nullable=False, default=InstitutionStatus.PENDING.value, index=True)
    approved_at = Column(DateTime, nullable=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    settings = relationship("InstitutionSettings", back_populates="institution", uselist=False, cascade="all, delete-orphan")
    memberships = relationship("InstitutionMembership", back_populates="institution", cascade="all, delete-orphan")
    invites = relationship("InstitutionInvite", back_populates="institution", cascade="all, delete-orphan")
    usage_metrics = relationship("UsageMetrics", back_populates="institution", cascade="all, delete-orphan")
    classes = relationship("Class", back_populates="institution")
    students = relationship("Student", back_populates="institution")
    faculty_members = relationship("Faculty", back_populates="institution")
    subjects = relationship("Subject", back_populates="institution")


class InstitutionSettings(Base):
    __tablename__ = "institution_settings"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    academic_year = Column(String(32), nullable=False, default="2026-27")
    timezone = Column(String(64), nullable=False, default="Asia/Kolkata")
    primary_color = Column(String(32), nullable=False, default="#2563eb")
    accent_color = Column(String(32), nullable=False, default="#4f46e5")
    min_attendance_threshold = Column(Integer, nullable=False, default=75)
    qr_rotation_seconds = Column(Integer, nullable=False, default=15)
    default_session_duration_minutes = Column(Integer, nullable=False, default=5)
    require_presence_code = Column(Boolean, nullable=False, default=True)
    allow_faculty_device_reset = Column(Boolean, nullable=False, default=True)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    institution = relationship("Institution", back_populates="settings")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    full_name = Column(String(255), nullable=False)
    # Legacy global role column kept for transitional compatibility; InstitutionMembership.role is authoritative.
    role = Column(String(50), nullable=False, default=UserRole.STUDENT.value)
    is_platform_admin = Column(Boolean, nullable=False, default=False)
    email_verified = Column(Boolean, nullable=False, default=True)
    is_active = Column(Boolean, nullable=False, default=True)
    must_change_password = Column(Boolean, nullable=False, default=False)
    password_changed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    memberships = relationship(
        "InstitutionMembership",
        back_populates="user",
        foreign_keys="InstitutionMembership.user_id",
        cascade="all, delete-orphan",
    )
    student_profiles = relationship("Student", back_populates="user")
    faculty_profiles = relationship("Faculty", back_populates="user")
    audit_logs = relationship("AuditLog", back_populates="user")
    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")

    @property
    def student_profile(self):
        return self.student_profiles[0] if self.student_profiles else None

    @property
    def faculty_profile(self):
        return self.faculty_profiles[0] if self.faculty_profiles else None


class InstitutionMembership(Base):
    __tablename__ = "institution_memberships"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(50), nullable=False)
    status = Column(String(32), nullable=False, default=MembershipStatus.ACTIVE.value)
    is_default = Column(Boolean, nullable=False, default=False)
    cr_class_id = Column(Integer, ForeignKey("classes.id", ondelete="SET NULL"), nullable=True, index=True)
    invited_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    joined_at = Column(DateTime, default=utc_now, nullable=False)
    suspended_at = Column(DateTime, nullable=True)

    user = relationship("User", back_populates="memberships", foreign_keys=[user_id])
    institution = relationship("Institution", back_populates="memberships")
    cr_class = relationship("Class", foreign_keys=[cr_class_id])
    invited_by_user = relationship("User", foreign_keys=[invited_by_user_id])

    __table_args__ = (
        UniqueConstraint("user_id", "institution_id", name="uq_user_institution_membership"),
        CheckConstraint(
            "role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT', 'CLASS_CR')",
            name="ck_membership_valid_role",
        ),
        Index("ix_membership_inst_role_status", "institution_id", "role", "status"),
    )


class InstitutionInvite(Base):
    __tablename__ = "institution_invites"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    email = Column(String(255), nullable=False, index=True)
    full_name = Column(String(255), nullable=True)
    role = Column(String(50), nullable=False)
    token_hash = Column(String(128), unique=True, nullable=False, index=True)
    status = Column(String(32), nullable=False, default=InviteStatus.PENDING.value, index=True)
    metadata_json = Column(Text, nullable=True)
    invited_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    accepted_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    expires_at = Column(DateTime, nullable=False)
    accepted_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    revoked_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    institution = relationship("Institution", back_populates="invites")
    invited_by_user = relationship("User", foreign_keys=[invited_by_user_id])
    accepted_by_user = relationship("User", foreign_keys=[accepted_by_user_id])
    revoked_by_user = relationship("User", foreign_keys=[revoked_by_user_id])

    __table_args__ = (
        CheckConstraint(
            "role IN ('INSTITUTION_ADMIN', 'FACULTY', 'STUDENT')",
            name="ck_invite_no_platform_admin",
        ),
        Index("ix_invite_inst_email_status", "institution_id", "email", "status"),
    )


class UsageMetrics(Base):
    __tablename__ = "usage_metrics"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    metric_date = Column(Date, nullable=False)
    total_students = Column(Integer, nullable=False, default=0)
    total_faculty = Column(Integer, nullable=False, default=0)
    total_classes = Column(Integer, nullable=False, default=0)
    sessions_conducted = Column(Integer, nullable=False, default=0)
    attendance_marks_count = Column(Integer, nullable=False, default=0)
    active_devices_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    institution = relationship("Institution", back_populates="usage_metrics")

    __table_args__ = (
        UniqueConstraint("institution_id", "metric_date", name="uq_usage_metrics_inst_date"),
    )


class BulkImportJob(Base):
    __tablename__ = "bulk_import_jobs"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    uploaded_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    import_type = Column(String(32), nullable=False)  # STUDENT | FACULTY
    filename = Column(String(255), nullable=False)
    file_hash = Column(String(128), nullable=True, index=True)
    status = Column(String(32), nullable=False, default=BulkImportStatus.PENDING.value)
    total_rows = Column(Integer, nullable=False, default=0)
    success_count = Column(Integer, nullable=False, default=0)
    skipped_count = Column(Integer, nullable=False, default=0)
    error_count = Column(Integer, nullable=False, default=0)
    errors_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    completed_at = Column(DateTime, nullable=True)

    institution = relationship("Institution")
    uploaded_by_user = relationship("User", foreign_keys=[uploaded_by_user_id])


class UserSession(Base):
    __tablename__ = "user_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True, index=True)
    jti = Column(String(128), unique=True, nullable=False, index=True)
    refresh_token_hash = Column(String(128), unique=True, nullable=True, index=True)
    revoked_at = Column(DateTime, nullable=True)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    ip_address = Column(String(64), nullable=True)
    user_agent = Column(Text, nullable=True)

    user = relationship("User", back_populates="sessions")
    institution = relationship("Institution")


class Class(Base):
    __tablename__ = "classes"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, nullable=False)
    code = Column(String, nullable=False)
    department = Column(String, nullable=True)
    semester = Column(String, nullable=False)
    room_no = Column(String, nullable=False)
    academic_year = Column(String, nullable=False)
    term_start = Column(Date, nullable=False)
    term_end = Column(Date, nullable=False)

    institution = relationship("Institution", back_populates="classes")
    students = relationship("Student", back_populates="student_class")
    timetable_entries = relationship("TimetableEntry", back_populates="class_obj")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_class_inst_code"),
        Index("ix_classes_inst_code", "institution_id", "code"),
    )


class Student(Base):
    __tablename__ = "students"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    enrollment_no = Column(String, index=True, nullable=False)
    roll_no = Column(String, nullable=False)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    semester = Column(String, nullable=False)
    branch = Column(String, nullable=False)

    institution = relationship("Institution", back_populates="students")
    user = relationship("User", back_populates="student_profiles")
    student_class = relationship("Class", back_populates="students")
    attendance_records = relationship("AttendanceRecord", back_populates="student")
    devices = relationship("Device", back_populates="student")

    __table_args__ = (
        UniqueConstraint("institution_id", "user_id", name="uq_student_inst_user"),
        UniqueConstraint("institution_id", "enrollment_no", name="uq_student_inst_enrollment"),
        Index("ix_students_inst_class", "institution_id", "class_id"),
    )


class Faculty(Base):
    __tablename__ = "faculty"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    employee_code = Column(String, nullable=False)
    department = Column(String, nullable=False)
    abbreviation = Column(String, nullable=True)

    institution = relationship("Institution", back_populates="faculty_members")
    user = relationship("User", back_populates="faculty_profiles")
    timetable_entries = relationship("TimetableEntry", back_populates="faculty")

    __table_args__ = (
        UniqueConstraint("institution_id", "user_id", name="uq_faculty_inst_user"),
        UniqueConstraint("institution_id", "employee_code", name="uq_faculty_inst_emp_code"),
        Index("ix_faculty_inst_dept", "institution_id", "department"),
    )


class Subject(Base):
    __tablename__ = "subjects"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    code = Column(String, index=True, nullable=False)
    name = Column(String, nullable=False)
    credits = Column(Integer, default=3)
    subject_type = Column(String, default=SubjectType.THEORY.value)

    institution = relationship("Institution", back_populates="subjects")
    timetable_entries = relationship("TimetableEntry", back_populates="subject")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_subject_inst_code"),
        Index("ix_subjects_inst_code", "institution_id", "code"),
    )


class TimetableEntry(Base):
    __tablename__ = "timetable_entries"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    faculty_id = Column(Integer, ForeignKey("faculty.id"), nullable=False)
    day_of_week = Column(Integer, nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)
    room = Column(String, nullable=False)
    effective_from = Column(Date, nullable=False)
    effective_until = Column(Date, nullable=False)

    institution = relationship("Institution")
    class_obj = relationship("Class", back_populates="timetable_entries")
    subject = relationship("Subject", back_populates="timetable_entries")
    faculty = relationship("Faculty", back_populates="timetable_entries")
    scheduled_lectures = relationship("ScheduledLecture", back_populates="timetable_entry")

    __table_args__ = (
        Index("ix_tt_inst_class_day", "institution_id", "class_id", "day_of_week"),
    )


class ScheduledLecture(Base):
    __tablename__ = "scheduled_lectures"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    timetable_id = Column(Integer, ForeignKey("timetable_entries.id"), nullable=False)
    date = Column(Date, nullable=False, index=True)
    scheduled_start = Column(Time, nullable=False)
    scheduled_end = Column(Time, nullable=False)
    lecture_number = Column(Integer, default=1)
    status = Column(String, default=LectureStatus.SCHEDULED.value)
    cancel_reason = Column(String, nullable=True)
    rescheduled_date = Column(Date, nullable=True)
    rescheduled_start = Column(Time, nullable=True)
    rescheduled_end = Column(Time, nullable=True)
    created_at = Column(DateTime, default=utc_now)

    institution = relationship("Institution")
    timetable_entry = relationship("TimetableEntry", back_populates="scheduled_lectures")
    attendance_session = relationship("AttendanceSession", back_populates="scheduled_lecture", uselist=False)

    __table_args__ = (
        Index("ix_lec_inst_date", "institution_id", "date"),
    )


class AttendanceSession(Base):
    __tablename__ = "attendance_sessions"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    scheduled_lecture_id = Column(Integer, ForeignKey("scheduled_lectures.id"), unique=True, nullable=False)
    token = Column(String, unique=True, index=True, nullable=False)
    status = Column(String, default=SessionStatus.ACTIVE.value)
    opened_at = Column(DateTime, default=utc_now)
    closed_at = Column(DateTime, nullable=True)
    duration_minutes = Column(Integer, default=5)

    # Remote QR sharing defense: classroom-only presence challenge synchronized with 15s windows
    presence_code = Column(String(16), nullable=True)
    presence_code_expires_at = Column(DateTime, nullable=True)
    presence_challenge_required = Column(Boolean, default=True, nullable=False)

    institution = relationship("Institution")
    scheduled_lecture = relationship("ScheduledLecture", back_populates="attendance_session")
    records = relationship("AttendanceRecord", back_populates="session")
    presence_windows = relationship("SessionPresenceWindow", back_populates="session", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_sess_inst_status", "institution_id", "status"),
    )


class SessionPresenceWindow(Base):
    __tablename__ = "session_presence_windows"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("attendance_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    window_index = Column(Integer, nullable=False)
    presence_code = Column(String(16), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    institution = relationship("Institution")
    session = relationship("AttendanceSession", back_populates="presence_windows")

    __table_args__ = (
        UniqueConstraint("session_id", "window_index", name="uq_session_window_index"),
        Index("ix_spw_inst_sess_win", "institution_id", "session_id", "window_index"),
    )


class Device(Base):
    __tablename__ = "devices"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=True, index=True)
    device_token = Column(String, unique=True, index=True, nullable=False)
    device_secret_hash = Column(String, nullable=True)
    status = Column(String, default=DeviceStatus.ACTIVE.value, nullable=False)
    user_agent = Column(Text, nullable=True)
    first_used_at = Column(DateTime, default=utc_now)
    registered_at = Column(DateTime, default=utc_now)
    last_used_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    revoked_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    revocation_reason = Column(String, nullable=True)

    institution = relationship("Institution")
    student = relationship("Student", back_populates="devices")
    revoked_by_user = relationship("User", foreign_keys=[revoked_by_user_id])
    attendance_records = relationship("AttendanceRecord", back_populates="device")

    __table_args__ = (
        Index(
            "uq_one_active_device_per_student",
            "student_id",
            unique=True,
            sqlite_where=text("status = 'ACTIVE'"),
            postgresql_where=text("status = 'ACTIVE'"),
        ),
        Index("ix_devices_inst_student_status", "institution_id", "student_id", "status"),
    )


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, nullable=False, index=True)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    ip_address = Column(String(64), nullable=True)

    user = relationship("User")


class DeviceReplacementRequest(Base):
    __tablename__ = "device_replacement_requests"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    reason = Column(String(500), nullable=False)
    status = Column(String(32), nullable=False, default="PENDING", index=True)  # PENDING | APPROVED | REJECTED
    reviewed_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    review_note = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    reviewed_at = Column(DateTime, nullable=True)

    institution = relationship("Institution")
    student = relationship("Student")
    reviewed_by_user = relationship("User", foreign_keys=[reviewed_by_user_id])


class DeviceResetLog(Base):
    __tablename__ = "device_reset_logs"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False, index=True)
    faculty_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    old_device_id = Column(Integer, ForeignKey("devices.id"), nullable=True)
    reason = Column(String, nullable=False)
    timestamp = Column(DateTime, default=utc_now, nullable=False)
    ip_address = Column(String, nullable=True)

    institution = relationship("Institution")
    student = relationship("Student")
    faculty_user = relationship("User", foreign_keys=[faculty_user_id])
    old_device = relationship("Device", foreign_keys=[old_device_id])


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("attendance_sessions.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=True)
    timestamp = Column(DateTime, default=utc_now)
    status = Column(String, default=AttendanceStatus.PRESENT.value)
    source = Column(String, default=AttendanceSource.QR_SCAN.value)
    remarks = Column(String, nullable=True)

    institution = relationship("Institution")
    session = relationship("AttendanceSession", back_populates="records")
    student = relationship("Student", back_populates="attendance_records")
    device = relationship("Device", back_populates="attendance_records")

    __table_args__ = (
        UniqueConstraint("session_id", "student_id", name="uq_session_student"),
        UniqueConstraint("session_id", "device_id", name="uq_session_device"),
        Index("ix_att_rec_inst_sess", "institution_id", "session_id"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    institution_id = Column(Integer, ForeignKey("institutions.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    action = Column(String, nullable=False)
    entity = Column(String, nullable=False)
    entity_id = Column(String, nullable=True)
    details = Column(Text, nullable=True)
    ip_address = Column(String, nullable=True)
    timestamp = Column(DateTime, default=utc_now)

    institution = relationship("Institution")
    user = relationship("User", back_populates="audit_logs")

    __table_args__ = (
        Index("ix_audit_inst_ts", "institution_id", "timestamp"),
    )
