import os
import io
import datetime
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
import qrcode

from app.config import settings
from app.database import get_db, utc_now
from app.auth.deps import (
    get_active_institution, get_current_membership,
    require_faculty_or_cr, require_student,
)
from app.models.schema import (
    Institution, InstitutionMembership, MembershipRole,
    AttendanceSession, ScheduledLecture, Student, AttendanceRecord,
)
from app.schemas.pydantic_models import (
    LectureConfirmRequest, StartAttendanceRequest, MarkAttendanceRequest, EditAttendanceRequest,
)
from app.services.attendance_service import (
    confirm_lecture, start_attendance_session, close_attendance_session,
    mark_student_attendance, edit_student_attendance, rotate_session_presence_code,
    get_faculty_live_qr_payload, auto_close_expired_session,
)
from app.services.rate_limiter import (
    attendance_rate_limiter, USER_MAX_REQUESTS, USER_WINDOW_SECONDS,
    IP_MAX_REQUESTS, IP_WINDOW_SECONDS,
)

router = APIRouter()


def _assert_cr_lecture_scope(db: Session, membership: InstitutionMembership, institution_id: int, lecture_id: int):
    if membership.role != MembershipRole.CLASS_CR.value:
        return
    lec = db.query(ScheduledLecture).filter(
        ScheduledLecture.id == lecture_id,
        ScheduledLecture.institution_id == institution_id,
    ).first()
    if not lec:
        raise HTTPException(status_code=404, detail="Scheduled lecture not found.")
    if lec.timetable_entry.class_id != membership.cr_class_id:
        raise HTTPException(status_code=403, detail="Class CR can only manage lectures for their assigned class.")


def _assert_cr_session_scope(db: Session, membership: InstitutionMembership, institution_id: int, session_id: int):
    if membership.role != MembershipRole.CLASS_CR.value:
        return
    sess = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Attendance session not found.")
    if sess.scheduled_lecture.timetable_entry.class_id != membership.cr_class_id:
        raise HTTPException(status_code=403, detail="Class CR can only manage sessions for their assigned class.")


@router.post("/lecture/{lecture_id}/confirm")
async def api_confirm_lecture(
    lecture_id: int,
    req: LectureConfirmRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_lecture_scope(db, membership, institution.id, lecture_id)
    lecture = await confirm_lecture(
        db=db,
        lecture_id=lecture_id,
        institution_id=institution.id,
        status_str=req.status,
        cancel_reason=req.cancel_reason,
        rescheduled_date_str=req.rescheduled_date,
        rescheduled_start_str=req.rescheduled_start,
        rescheduled_end_str=req.rescheduled_end,
        user_id=membership.user_id,
    )
    return {"message": f"Lecture status updated to {lecture.status}", "lecture_id": lecture.id, "status": lecture.status}


@router.post("/lecture/{lecture_id}/start")
async def api_start_attendance(
    lecture_id: int,
    req: StartAttendanceRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_lecture_scope(db, membership, institution.id, lecture_id)
    session = await start_attendance_session(
        db=db,
        lecture_id=lecture_id,
        institution_id=institution.id,
        duration_minutes=req.duration_minutes,
        user_id=membership.user_id,
    )
    live = await get_faculty_live_qr_payload(db, session.id, institution.id)
    return {
        "message": "Attendance session started",
        "session_id": session.id,
        "token": session.token,
        "rotating_token": live["rotating_token"],
        "window_index": live["window_index"],
        "window_seconds": live["window_seconds"],
        "server_time": live["server_time"],
        "seconds_remaining": live["seconds_remaining"],
        "duration_minutes": session.duration_minutes,
        "status": session.status,
        "presence_code": live["presence_code"],
        "presence_code_expires_at": session.presence_code_expires_at.isoformat() if session.presence_code_expires_at else None,
    }


@router.post("/session/{session_id}/close")
async def api_close_attendance(
    session_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_session_scope(db, membership, institution.id, session_id)
    session = await close_attendance_session(
        db=db,
        session_id=session_id,
        institution_id=institution.id,
        user_id=membership.user_id,
    )
    return {"message": "Attendance session closed successfully", "session_id": session.id, "status": session.status}


@router.get("/session/{token_or_id}/details")
async def api_get_session_details(
    token_or_id: str,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    if token_or_id.isdigit():
        session = db.query(AttendanceSession).filter(
            AttendanceSession.id == int(token_or_id),
            AttendanceSession.institution_id == institution.id,
        ).first()
    else:
        session = db.query(AttendanceSession).filter(
            AttendanceSession.token == token_or_id,
            AttendanceSession.institution_id == institution.id,
        ).first()

    if not session:
        raise HTTPException(status_code=404, detail="Attendance session not found.")

    await auto_close_expired_session(db, session)
    lecture = session.scheduled_lecture
    timetable = lecture.timetable_entry
    class_id = timetable.class_id

    if membership.role == MembershipRole.CLASS_CR.value and class_id != membership.cr_class_id:
        raise HTTPException(status_code=403, detail="Class CR can only view sessions for their assigned class.")

    all_students = db.query(Student).filter(
        Student.institution_id == institution.id,
        Student.class_id == class_id,
    ).order_by(Student.roll_no).all()
    records = db.query(AttendanceRecord).filter(
        AttendanceRecord.institution_id == institution.id,
        AttendanceRecord.session_id == session.id,
    ).all()
    record_map = {r.student_id: r for r in records}

    student_list = []
    present_count = 0

    for st in all_students:
        rec = record_map.get(st.id)
        st_status = rec.status if rec else ("ABSENT" if session.status == "CLOSED" else "PENDING")
        if st_status == "PRESENT":
            present_count += 1

        student_list.append({
            "id": st.id,
            "roll_no": st.roll_no,
            "enrollment_no": st.enrollment_no,
            "name": st.user.full_name,
            "status": st_status,
            "timestamp": rec.timestamp.strftime("%H:%M:%S") if rec and rec.timestamp else "-",
            "source": rec.source if rec else "-",
            "remarks": rec.remarks if rec else "-",
        })

    expires_at = session.opened_at + datetime.timedelta(minutes=session.duration_minutes) if session.opened_at else None
    remaining_seconds = max(0, int((expires_at - utc_now()).total_seconds())) if expires_at and session.status == "ACTIVE" else 0

    is_faculty_or_admin = membership.role in (
        MembershipRole.FACULTY.value,
        MembershipRole.INSTITUTION_ADMIN.value,
        MembershipRole.CLASS_CR.value,
    )

    details_dict = {
        "institution_id": institution.id,
        "institution_name": institution.name,
        "session_id": session.id,
        "token": session.token if is_faculty_or_admin else None,
        "status": session.status,
        "opened_at": session.opened_at.isoformat() if session.opened_at else None,
        "closed_at": session.closed_at.isoformat() if session.closed_at else None,
        "duration_minutes": session.duration_minutes,
        "remaining_seconds": remaining_seconds,
        "lecture": {
            "id": lecture.id,
            "date": lecture.date.isoformat(),
            "scheduled_start": lecture.scheduled_start.strftime("%H:%M"),
            "scheduled_end": lecture.scheduled_end.strftime("%H:%M"),
            "subject_code": timetable.subject.code,
            "subject_name": timetable.subject.name,
            "faculty_name": timetable.faculty.user.full_name,
            "room": timetable.room,
            "class_name": timetable.class_obj.name,
            "semester": timetable.class_obj.semester,
        },
        "stats": {
            "total_students": len(all_students),
            "present_count": present_count,
            "percentage": round((present_count / len(all_students) * 100), 1) if all_students else 0.0,
        },
        "students": student_list if is_faculty_or_admin else [],
    }

    if is_faculty_or_admin:
        if session.status == "ACTIVE":
            try:
                live = await get_faculty_live_qr_payload(db, session.id, institution.id)
                details_dict["rotating_token"] = live["rotating_token"]
                details_dict["presence_code"] = live["presence_code"]
                details_dict["window_index"] = live["window_index"]
                details_dict["window_seconds"] = live["window_seconds"]
                details_dict["server_time"] = live["server_time"]
                details_dict["seconds_remaining"] = live["seconds_remaining"]
                details_dict["window_expires_at"] = live["window_expires_at"]
            except HTTPException:
                details_dict["status"] = session.status
        else:
            details_dict["presence_code"] = None

    return details_dict


@router.post("/session/{session_id}/presence-code/rotate")
async def api_rotate_presence_code(
    session_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_session_scope(db, membership, institution.id, session_id)
    session = await rotate_session_presence_code(
        db=db,
        session_id=session_id,
        institution_id=institution.id,
        user_id=membership.user_id,
    )
    return {
        "message": "Classroom presence code rotated successfully",
        "session_id": session.id,
        "presence_code": session.presence_code,
        "presence_code_expires_at": session.presence_code_expires_at.isoformat() if session.presence_code_expires_at else None,
    }


@router.post("/mark")
async def api_mark_attendance(
    req: MarkAttendanceRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_student),
):
    user_key = f"user:{membership.user_id}:inst:{institution.id}"
    allowed, retry_after = attendance_rate_limiter.is_allowed(
        user_key, USER_MAX_REQUESTS, USER_WINDOW_SECONDS
    )
    if not allowed:
        retry_val = str(int(retry_after) or 1)
        raise HTTPException(
            status_code=429,
            detail=f"Too many attendance attempts. Please wait {retry_after} seconds before retrying.",
            headers={"Retry-After": retry_val},
        )

    client_ip = request.client.host if request.client else "unknown"
    ip_key = f"ip:{client_ip}"
    ip_allowed, ip_retry_after = attendance_rate_limiter.is_allowed(
        ip_key, IP_MAX_REQUESTS, IP_WINDOW_SECONDS
    )
    if not ip_allowed:
        ip_retry_val = str(int(ip_retry_after) or 1)
        raise HTTPException(
            status_code=429,
            detail=f"Classroom network attendance burst limit reached. Please wait {ip_retry_after} seconds.",
            headers={"Retry-After": ip_retry_val},
        )

    device_token = req.device_token or request.headers.get("X-Device-Token") or request.cookies.get("smartattend_device_id")
    device_secret = req.device_secret or request.headers.get("X-Device-Secret") or request.cookies.get("smartattend_device_secret")
    presence_code = req.presence_code or request.headers.get("X-Presence-Code")
    user_agent = request.headers.get("user-agent")

    res = await mark_student_attendance(
        db=db,
        session_token=req.session_token,
        student_user_id=membership.user_id,
        institution_id=institution.id,
        device_token=device_token,
        device_secret=device_secret,
        presence_code=presence_code,
        user_agent=user_agent,
        client_ip=client_ip,
    )

    if res.get("device_token"):
        response.set_cookie(
            key="smartattend_device_id",
            value=res["device_token"],
            max_age=365 * 24 * 3600,
            httponly=True,
            secure=settings.COOKIE_SECURE,
            samesite=settings.COOKIE_SAMESITE,
        )
    return res


@router.post("/session/{session_id}/edit")
async def api_edit_attendance(
    session_id: int,
    req: EditAttendanceRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_session_scope(db, membership, institution.id, session_id)
    rec = await edit_student_attendance(
        db=db,
        session_id=session_id,
        institution_id=institution.id,
        student_id=req.student_id,
        new_status=req.status,
        remarks=req.remarks,
        faculty_user_id=membership.user_id,
    )
    return {"message": "Attendance record updated", "student_id": rec.student_id, "status": rec.status}


@router.get("/qr-code/{token}")
def api_generate_qr_code(token: str, request: Request):
    env_frontend = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    allowed_origins = {o.rstrip("/") for o in settings.CORS_ORIGINS if o}
    if env_frontend:
        allowed_origins.add(env_frontend)

    client_frontend = None
    referer = request.headers.get("referer")
    origin = request.headers.get("origin")
    candidate = None
    if referer:
        try:
            parsed = urlparse(referer)
            candidate = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
        except Exception:
            candidate = None
    elif origin:
        candidate = origin.rstrip("/")

    if candidate and candidate in allowed_origins:
        client_frontend = candidate

    if client_frontend:
        frontend_url = client_frontend
    elif env_frontend:
        frontend_url = env_frontend
    elif settings.CORS_ORIGINS:
        frontend_url = settings.CORS_ORIGINS[0].rstrip("/")
    else:
        frontend_url = "http://localhost:3000"

    url = f"{frontend_url}/attendance/{token}"
    img = qrcode.make(url)
    img_byte_arr = io.BytesIO()
    img.save(img_byte_arr, format="PNG")
    img_byte_arr.seek(0)
    return StreamingResponse(img_byte_arr, media_type="image/png")


@router.get("/session/{session_id}/rotating-token")
async def api_get_rotating_token(
    session_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    _assert_cr_session_scope(db, membership, institution.id, session_id)
    return await get_faculty_live_qr_payload(db, session_id, institution.id)
