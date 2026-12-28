from pydantic import BaseModel, ConfigDict, Field, BeforeValidator
from typing import Optional, List, Any, Dict, Annotated
import datetime
import re


def _validate_email(v: str) -> str:
    if not isinstance(v, str):
        raise ValueError("Email must be a string")
    cleaned = v.strip().lower()
    if not re.match(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$", cleaned):
        raise ValueError("Invalid email address format")
    return cleaned


ValidatedEmail = Annotated[str, BeforeValidator(_validate_email)]


# --- Auth & Multi-Tenant Identity Schemas ---
class LoginRequest(BaseModel):
    email_or_enrollment: str
    password: str
    institution_id: Optional[int] = None
    institution_slug: Optional[str] = None


class SelectInstitutionRequest(BaseModel):
    institution_id: int


class RefreshTokenRequest(BaseModel):
    refresh_token: Optional[str] = None


class InstitutionSummary(BaseModel):
    id: int
    name: str
    slug: str
    institution_type: str
    logo_url: Optional[str] = None
    status: str
    academic_year: Optional[str] = None
    primary_color: Optional[str] = None
    accent_color: Optional[str] = None
    min_attendance_threshold: Optional[int] = 75
    qr_rotation_seconds: Optional[int] = 15

    model_config = ConfigDict(from_attributes=True)


class MembershipSummary(BaseModel):
    id: int
    institution_id: int
    institution_name: str
    institution_slug: str
    institution_logo_url: Optional[str] = None
    role: str
    status: str
    is_default: bool = False
    cr_class_id: Optional[int] = None
    cr_class_name: Optional[str] = None
    cr_class_code: Optional[str] = None


class StudentResponse(BaseModel):
    id: int
    institution_id: Optional[int] = None
    user_id: int
    enrollment_no: str
    roll_no: str
    semester: str
    branch: str
    class_id: int

    model_config = ConfigDict(from_attributes=True)


class FacultyResponse(BaseModel):
    id: int
    institution_id: Optional[int] = None
    user_id: int
    employee_code: str
    department: str
    abbreviation: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class UserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    is_platform_admin: bool = False
    email_verified: bool = True
    must_change_password: bool = False
    active_institution: Optional[InstitutionSummary] = None
    active_role: Optional[str] = None
    cr_class_id: Optional[int] = None
    cr_class_name: Optional[str] = None
    cr_class_code: Optional[str] = None
    memberships: List[MembershipSummary] = []
    student_profile: Optional[StudentResponse] = None
    faculty_profile: Optional[FacultyResponse] = None

    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    requires_institution_selection: bool = False
    must_change_password: bool = False
    active_institution: Optional[InstitutionSummary] = None
    active_role: Optional[str] = None
    cr_class_id: Optional[int] = None
    cr_class_name: Optional[str] = None
    cr_class_code: Optional[str] = None
    memberships: List[MembershipSummary] = []
    user: UserResponse


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: ValidatedEmail


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10)
    new_password: str = Field(..., min_length=8, max_length=128)


class ClassCRAssignRequest(BaseModel):
    email: ValidatedEmail
    full_name: str = Field(..., min_length=2, max_length=120)


class ClassPromoteRequest(BaseModel):
    target_class_id: Optional[int] = None
    new_name: Optional[str] = Field(None, min_length=2, max_length=120)
    new_code: Optional[str] = Field(None, min_length=2, max_length=60)
    new_semester: Optional[str] = Field(None, min_length=1, max_length=20)
    new_room_no: Optional[str] = Field(None, min_length=1, max_length=32)
    new_academic_year: Optional[str] = Field("2026-27", min_length=4, max_length=32)
    new_term_start: Optional[datetime.date] = None
    new_term_end: Optional[datetime.date] = None
    student_ids: Optional[List[int]] = None
    cr_action: str = Field("reset")  # "reset" | "transfer"
    timetable_action: str = Field("end")  # "end" | "copy" | "keep"


# --- Institution & Onboarding Schemas ---
class InstitutionRegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    official_email: ValidatedEmail
    contact_person: str = Field(..., min_length=2, max_length=255)
    phone: str = Field(..., min_length=5, max_length=50)
    institution_type: str = "COLLEGE"
    website: Optional[str] = None
    slug: Optional[str] = None
    admin_full_name: Optional[str] = None
    admin_password: Optional[str] = Field(default=None, min_length=8)


class InstitutionApprovalRequest(BaseModel):
    status: str  # ACTIVE | SUSPENDED
    reason: Optional[str] = None


class InstitutionSettingsUpdateRequest(BaseModel):
    academic_year: Optional[str] = None
    timezone: Optional[str] = None
    primary_color: Optional[str] = None
    accent_color: Optional[str] = None
    min_attendance_threshold: Optional[int] = Field(default=None, ge=0, le=100)
    default_session_duration_minutes: Optional[int] = Field(default=None, ge=1, le=120)
    require_presence_code: Optional[bool] = None
    allow_faculty_device_reset: Optional[bool] = None
    logo_url: Optional[str] = None


class InviteCreateRequest(BaseModel):
    email: ValidatedEmail
    full_name: Optional[str] = None
    role: str  # INSTITUTION_ADMIN | FACULTY | STUDENT
    expires_hours: int = Field(default=72, ge=1, le=720)
    metadata: Optional[Dict[str, Any]] = None


class ManualAccountCreateRequest(BaseModel):
    email: ValidatedEmail
    full_name: str = Field(..., min_length=2, max_length=255)
    role: str  # INSTITUTION_ADMIN | FACULTY | STUDENT
    # Optional mode: "invite" (backward-compatible default) or "direct" (creates account + temp password)
    onboarding_mode: Optional[str] = "invite"
    # Student fields
    enrollment_no: Optional[str] = None
    roll_no: Optional[str] = None
    class_id: Optional[int] = None
    semester: Optional[str] = None
    branch: Optional[str] = None
    # Faculty fields
    employee_code: Optional[str] = None
    department: Optional[str] = None
    abbreviation: Optional[str] = None


class StudentUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=255)
    enrollment_no: Optional[str] = None
    roll_no: Optional[str] = None
    class_id: Optional[int] = None
    semester: Optional[str] = None
    branch: Optional[str] = None
    is_active: Optional[bool] = None


class FacultyUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=255)
    employee_code: Optional[str] = None
    department: Optional[str] = None
    abbreviation: Optional[str] = None
    is_active: Optional[bool] = None


class InviteAcceptRequest(BaseModel):
    token: str
    full_name: Optional[str] = None
    password: Optional[str] = Field(default=None, min_length=8)


class MembershipRoleUpdateRequest(BaseModel):
    role: str  # INSTITUTION_ADMIN | FACULTY | STUDENT


# --- Academic Management Schemas ---
class ClassCreateRequest(BaseModel):
    name: str
    code: str
    department: Optional[str] = None
    semester: str
    room_no: str
    academic_year: str = "2026-27"
    term_start: datetime.date
    term_end: datetime.date


class SubjectCreateRequest(BaseModel):
    code: str
    name: str
    credits: int = 3
    subject_type: str = "THEORY"


class TimetableCreateRequest(BaseModel):
    class_id: int
    subject_id: int
    faculty_id: int
    day_of_week: int = Field(..., ge=0, le=6)
    start_time: str  # HH:MM
    end_time: str  # HH:MM
    room: str
    effective_from: datetime.date
    effective_until: datetime.date


# --- Timetable & Lecture Schemas ---
class TimetableEntryResponse(BaseModel):
    id: int
    day_of_week: int
    start_time: str
    end_time: str
    room: str
    subject_code: str
    subject_name: str
    faculty_name: str
    faculty_abbrev: Optional[str] = None
    subject_type: str


class LectureConfirmRequest(BaseModel):
    status: str  # CONFIRMED, CANCELLED, RESCHEDULED
    cancel_reason: Optional[str] = None
    rescheduled_date: Optional[str] = None  # YYYY-MM-DD
    rescheduled_start: Optional[str] = None  # HH:MM
    rescheduled_end: Optional[str] = None    # HH:MM


class ScheduledLectureResponse(BaseModel):
    id: int
    timetable_id: int
    date: str
    scheduled_start: str
    scheduled_end: str
    lecture_number: int
    status: str
    cancel_reason: Optional[str] = None
    rescheduled_date: Optional[str] = None
    rescheduled_start: Optional[str] = None
    rescheduled_end: Optional[str] = None
    subject_code: str
    subject_name: str
    faculty_name: str
    room: str
    active_session_token: Optional[str] = None
    session_status: Optional[str] = None
    opened_at: Optional[str] = None
    duration_minutes: Optional[int] = None


# --- Trusted Device Schemas ---
class DeviceRegisterRequest(BaseModel):
    device_token: Optional[str] = None
    user_agent: Optional[str] = None


class DeviceRegisterResponse(BaseModel):
    status: str
    message: str
    device_token: str
    device_secret: str
    student_id: int
    registered_at: str


class DeviceStatusResponse(BaseModel):
    has_trusted_device: bool
    status: str
    device_token: Optional[str] = None
    registered_at: Optional[str] = None
    is_current_device_trusted: bool = False
    message: Optional[str] = None


class DeviceResetRequest(BaseModel):
    student_id: int
    reason: str


class DeviceResetResponse(BaseModel):
    status: str
    message: str
    student_id: int
    revoked_count: int
    reset_at: str


class DeviceReplacementRequestCreate(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)


class DeviceReplacementRequestReview(BaseModel):
    decision: str  # APPROVE | REJECT
    review_note: Optional[str] = Field(default=None, max_length=500)


# --- Attendance Session & Record Schemas ---
class StartAttendanceRequest(BaseModel):
    duration_minutes: int = Field(default=5, ge=1, le=180)


class AttendanceSessionResponse(BaseModel):
    id: int
    scheduled_lecture_id: int
    token: str
    status: str
    opened_at: str
    duration_minutes: int
    qr_code_url: str
    total_students: int
    present_count: int
    presence_code: Optional[str] = None
    presence_code_expires_at: Optional[str] = None
    presence_challenge_required: Optional[bool] = True


class MarkAttendanceRequest(BaseModel):
    session_token: str
    device_token: Optional[str] = None
    device_secret: Optional[str] = None
    presence_code: Optional[str] = None


class AttendanceRecordResponse(BaseModel):
    id: int
    roll_no: str
    enrollment_no: str
    student_name: str
    status: str
    timestamp: Optional[str] = None
    source: Optional[str] = None
    device_status: Optional[str] = None


class EditAttendanceRequest(BaseModel):
    student_id: int
    status: str  # PRESENT or ABSENT
    remarks: Optional[str] = None


# --- Reports & Analytics Schemas ---
class StudentAttendanceSummary(BaseModel):
    subject_id: int
    subject_code: str
    subject_name: str
    faculty_name: str
    present_count: int
    total_conducted: int
    percentage: float


class OverallStudentDashboard(BaseModel):
    student: StudentResponse
    overall_percentage: float
    total_conducted: int
    total_present: int
    subject_summaries: List[StudentAttendanceSummary]


class AdminDashboardSummary(BaseModel):
    class_name: str
    semester: str
    total_students: int
    total_subjects: int
    overall_class_attendance: float
    low_attendance_students: List[dict]
    today_lectures_count: int
    conducted_lectures_count: int


class AuditLogResponse(BaseModel):
    id: int
    user_name: Optional[str] = None
    action: str
    entity: str
    entity_id: Optional[str] = None
    details: Optional[str] = None
    ip_address: Optional[str] = None
    timestamp: str


UserResponse.model_rebuild()
