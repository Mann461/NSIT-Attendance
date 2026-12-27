import datetime
from typing import Optional, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException

from app.config import settings
from app.database import utc_now
from app.models.schema import (
    ScheduledLecture, LectureStatus, AttendanceSession, SessionStatus,
    SessionPresenceWindow, AttendanceRecord, AttendanceStatus, AttendanceSource,
    Student, Device, DeviceStatus, AuditLog,
)
from app.auth.security import (
    generate_secure_session_token,
    generate_rotating_qr_token,
    verify_rotating_qr_token_details,
    get_qr_window_info,
    generate_presence_code,
    verify_presence_code,
    verify_device_secret,
)
from app.websocket.manager import ws_manager
from app.services.redis_service import redis_coordinator


def get_or_create_window_presence_code(
    db: Session,
    session: AttendanceSession,
    window_index: int,
    window_end_ts: int,
) -> tuple[str, bool]:
    """
    Atomically retrieves or creates the cryptographically random 4-digit classroom
    presence code for (session.id, window_index).
    Guarantees every backend instance returns the exact same code for a given window.
    Returns: (presence_code, was_newly_created)
    """
    # Fast read from Redis cache if available
    redis_client = redis_coordinator.connect_sync()
    cache_key = f"presence:{session.id}:{window_index}"
    if redis_client is not None:
        try:
            cached = redis_client.get(cache_key)
            if cached:
                return cached, False
        except Exception:
            pass

    existing = db.query(SessionPresenceWindow).filter(
        SessionPresenceWindow.session_id == session.id,
        SessionPresenceWindow.window_index == window_index,
    ).first()
    if existing:
        if redis_client is not None:
            try:
                redis_client.set(cache_key, existing.presence_code, ex=30)
            except Exception:
                pass
        return existing.presence_code, False

    expires_dt = datetime.datetime.fromtimestamp(window_end_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
    new_code = generate_presence_code(4)
    win_row = SessionPresenceWindow(
        institution_id=session.institution_id,
        session_id=session.id,
        window_index=window_index,
        presence_code=new_code,
        expires_at=expires_dt,
    )
    db.add(win_row)
    try:
        session.presence_code = new_code
        session.presence_code_expires_at = expires_dt
        db.commit()
        db.refresh(win_row)
        if redis_client is not None:
            try:
                redis_client.set(cache_key, win_row.presence_code, ex=30)
            except Exception:
                pass
        return win_row.presence_code, True
    except IntegrityError:
        # Concurrent request from another worker/instance created this window first
        db.rollback()
        winner = db.query(SessionPresenceWindow).filter(
            SessionPresenceWindow.session_id == session.id,
            SessionPresenceWindow.window_index == window_index,
        ).first()
        if not winner:
            raise
        if redis_client is not None:
            try:
                redis_client.set(cache_key, winner.presence_code, ex=30)
            except Exception:
                pass
        return winner.presence_code, False


async def get_faculty_live_qr_payload(
    db: Session,
    session_id: int,
    institution_id: int,
    now_ts: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Computes the synchronized 15-second rotating QR token and classroom presence code
    for an active attendance session using server time authority.
    """
    session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Attendance session not found")
    if session.status != SessionStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="Attendance session is not active")

    now_dt = (
        datetime.datetime.fromtimestamp(now_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
        if now_ts is not None
        else utc_now()
    )
    if await auto_close_expired_session(db, session, now_dt=now_dt):
        raise HTTPException(
            status_code=400,
            detail="This attendance session has closed automatically after its time window.",
        )

    win = get_qr_window_info(window_seconds=settings.QR_ROTATION_SECONDS, now_ts=now_ts)
    rotating_token = generate_rotating_qr_token(
        session.id,
        window_seconds=settings.QR_ROTATION_SECONDS,
        now_ts=win["server_time"],
    )
    presence_code, created_new = get_or_create_window_presence_code(
        db,
        session=session,
        window_index=win["window_index"],
        window_end_ts=win["window_end"],
    )

    payload = {
        "session_id": session.id,
        "institution_id": session.institution_id,
        "rotating_token": rotating_token,
        "presence_code": presence_code,
        "window_index": win["window_index"],
        "window_seconds": win["window_seconds"],
        "server_time": win["server_time"],
        "window_expires_at": win["window_end"],
        "seconds_remaining": win["seconds_remaining"],
    }

    if created_new:
        await ws_manager.broadcast_attendance_update(
            session.id,
            {
                "type": "QR_WINDOW_CHANGED",
                "session_id": session.id,
                "rotating_token": rotating_token,
                "presence_code": presence_code,
                "window_index": win["window_index"],
                "window_seconds": win["window_seconds"],
                "server_time": win["server_time"],
                "seconds_remaining": win["seconds_remaining"],
            },
            institution_id=session.institution_id,
        )

    return payload


async def confirm_lecture(
    db: Session,
    lecture_id: int,
    institution_id: int,
    status_str: str,
    cancel_reason: str = None,
    rescheduled_date_str: str = None,
    rescheduled_start_str: str = None,
    rescheduled_end_str: str = None,
    user_id: int = None,
):
    lecture = db.query(ScheduledLecture).filter(
        ScheduledLecture.id == lecture_id,
        ScheduledLecture.institution_id == institution_id,
    ).first()
    if not lecture:
        raise HTTPException(status_code=404, detail="Scheduled lecture not found")

    if status_str not in [LectureStatus.CONFIRMED.value, LectureStatus.CANCELLED.value, LectureStatus.RESCHEDULED.value]:
        raise HTTPException(status_code=400, detail="Invalid confirmation status")

    lecture.status = status_str

    if status_str == LectureStatus.CANCELLED.value:
        lecture.cancel_reason = cancel_reason or "Faculty unavailable"
    elif status_str == LectureStatus.RESCHEDULED.value:
        if rescheduled_date_str:
            lecture.rescheduled_date = datetime.datetime.strptime(rescheduled_date_str, "%Y-%m-%d").date()
        if rescheduled_start_str:
            lecture.rescheduled_start = datetime.datetime.strptime(rescheduled_start_str, "%H:%M").time()
        if rescheduled_end_str:
            lecture.rescheduled_end = datetime.datetime.strptime(rescheduled_end_str, "%H:%M").time()
        lecture.cancel_reason = cancel_reason

    audit = AuditLog(
        institution_id=lecture.institution_id,
        user_id=user_id,
        action=f"LECTURE_{status_str}",
        entity="ScheduledLecture",
        entity_id=str(lecture.id),
        details=f"Status set to {status_str}. Reason: {cancel_reason or 'N/A'}",
    )
    db.add(audit)
    db.commit()
    db.refresh(lecture)
    return lecture


async def start_attendance_session(
    db: Session,
    lecture_id: int,
    institution_id: int,
    duration_minutes: int = 5,
    user_id: int = None,
):
    lecture = db.query(ScheduledLecture).filter(
        ScheduledLecture.id == lecture_id,
        ScheduledLecture.institution_id == institution_id,
    ).first()
    if not lecture:
        raise HTTPException(status_code=404, detail="Scheduled lecture not found")

    if lecture.status not in [LectureStatus.CONFIRMED.value, LectureStatus.ACTIVE.value, LectureStatus.SCHEDULED.value]:
        raise HTTPException(status_code=400, detail=f"Cannot start attendance for lecture with status {lecture.status}")

    now = utc_now()
    win = get_qr_window_info(window_seconds=settings.QR_ROTATION_SECONDS)
    window_end_dt = datetime.datetime.fromtimestamp(win["window_end"], tz=datetime.timezone.utc).replace(tzinfo=None)

    if lecture.attendance_session:
        session = lecture.attendance_session
        already_running = (
            session.status == SessionStatus.ACTIVE.value
            and session.opened_at is not None
            and session.duration_minutes is not None
            and now < (session.opened_at + datetime.timedelta(minutes=session.duration_minutes))
        )
        if not already_running:
            session.status = SessionStatus.ACTIVE.value
            session.opened_at = now
            session.closed_at = None
            session.duration_minutes = duration_minutes
        session.presence_challenge_required = True
    else:
        token = generate_secure_session_token()
        session = AttendanceSession(
            institution_id=lecture.institution_id,
            scheduled_lecture_id=lecture.id,
            token=token,
            status=SessionStatus.ACTIVE.value,
            opened_at=now,
            duration_minutes=duration_minutes,
            presence_code=None,
            presence_code_expires_at=window_end_dt,
            presence_challenge_required=True,
        )
        db.add(session)
        db.flush()

    lecture.status = LectureStatus.ACTIVE.value
    db.commit()
    db.refresh(session)
    db.refresh(lecture)

    # Atomically bind current 15s window presence code
    presence_code, _ = get_or_create_window_presence_code(
        db,
        session=session,
        window_index=win["window_index"],
        window_end_ts=win["window_end"],
    )

    audit = AuditLog(
        institution_id=lecture.institution_id,
        user_id=user_id,
        action="ATTENDANCE_SESSION_STARTED",
        entity="AttendanceSession",
        entity_id=str(session.id),
        details=f"Duration: {duration_minutes} mins; 15s synchronized rotating QR & classroom code active",
    )
    db.add(audit)
    db.commit()
    db.refresh(session)
    return session


async def rotate_session_presence_code(
    db: Session,
    session_id: int,
    institution_id: int,
    user_id: int = None,
):
    session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Attendance session not found")
    if session.status != SessionStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="Attendance session is not active")

    win = get_qr_window_info(window_seconds=settings.QR_ROTATION_SECONDS)
    window_end_dt = datetime.datetime.fromtimestamp(win["window_end"], tz=datetime.timezone.utc).replace(tzinfo=None)
    new_code = generate_presence_code(4)
    while new_code == session.presence_code:
        new_code = generate_presence_code(4)

    win_row = db.query(SessionPresenceWindow).filter(
        SessionPresenceWindow.session_id == session.id,
        SessionPresenceWindow.window_index == win["window_index"],
    ).first()
    if win_row:
        win_row.presence_code = new_code
        win_row.expires_at = window_end_dt
    else:
        db.add(SessionPresenceWindow(
            institution_id=session.institution_id,
            session_id=session.id,
            window_index=win["window_index"],
            presence_code=new_code,
            expires_at=window_end_dt,
        ))

    session.presence_code = new_code
    session.presence_code_expires_at = window_end_dt

    redis_client = redis_coordinator.connect_sync()
    if redis_client is not None:
        try:
            redis_client.set(f"presence:{session.id}:{win['window_index']}", new_code, ex=30)
        except Exception:
            pass

    audit = AuditLog(
        institution_id=session.institution_id,
        user_id=user_id,
        action="PRESENCE_CODE_ROTATED",
        entity="AttendanceSession",
        entity_id=str(session.id),
        details="Manually rotated classroom presence challenge code for current window",
    )
    db.add(audit)
    db.commit()
    db.refresh(session)

    await ws_manager.broadcast_attendance_update(
        session.id,
        {
            "type": "PRESENCE_CODE_WINDOW_CHANGED",
            "presence_code": new_code,
            "window_index": win["window_index"],
            "seconds_remaining": win["seconds_remaining"],
        },
        institution_id=session.institution_id,
    )
    return session


def _finalize_session_closure_sync(
    db: Session,
    session: AttendanceSession,
    closed_at: datetime.datetime,
    user_id: Optional[int] = None,
    action: str = "ATTENDANCE_SESSION_CLOSED",
    details: str = "Session manually/automatically closed",
) -> AttendanceSession:
    session.status = SessionStatus.CLOSED.value
    session.closed_at = closed_at

    lecture = session.scheduled_lecture
    if lecture:
        lecture.status = LectureStatus.COMPLETED.value
        class_id = lecture.timetable_entry.class_id
        students = db.query(Student).filter(
            Student.institution_id == session.institution_id,
            Student.class_id == class_id,
        ).all()

        existing_records = db.query(AttendanceRecord).filter(
            AttendanceRecord.institution_id == session.institution_id,
            AttendanceRecord.session_id == session.id,
        ).all()
        existing_student_ids = {r.student_id for r in existing_records}

        for student in students:
            if student.id not in existing_student_ids:
                db.add(AttendanceRecord(
                    institution_id=session.institution_id,
                    session_id=session.id,
                    student_id=student.id,
                    device_id=None,
                    status=AttendanceStatus.ABSENT.value,
                    source=AttendanceSource.MANUAL_FACULTY.value,
                    remarks="Auto-marked absent on session close",
                ))

    db.add(AuditLog(
        institution_id=session.institution_id,
        user_id=user_id,
        action=action,
        entity="AttendanceSession",
        entity_id=str(session.id),
        details=details,
    ))
    db.commit()
    db.refresh(session)
    return session


def auto_close_expired_session_sync(
    db: Session,
    session: Optional[AttendanceSession],
    now_dt: Optional[datetime.datetime] = None,
) -> bool:
    """Closes an ACTIVE session once its configured duration (default 5 minutes) elapses."""
    if not session or session.status != SessionStatus.ACTIVE.value:
        return False
    if not session.opened_at or not session.duration_minutes:
        return False
    check_now = now_dt or utc_now()
    expires_at = session.opened_at + datetime.timedelta(minutes=session.duration_minutes)
    if check_now >= expires_at:
        _finalize_session_closure_sync(
            db=db,
            session=session,
            closed_at=expires_at,
            user_id=None,
            action="ATTENDANCE_SESSION_AUTO_CLOSED",
            details=f"Session auto-closed after {session.duration_minutes}-minute window",
        )
        return True
    return False


async def auto_close_expired_session(
    db: Session,
    session: Optional[AttendanceSession],
    now_dt: Optional[datetime.datetime] = None,
) -> bool:
    closed = auto_close_expired_session_sync(db, session, now_dt=now_dt)
    if closed and session is not None:
        await ws_manager.broadcast_attendance_update(
            session.id,
            {"type": "SESSION_CLOSED", "message": "Attendance session auto-closed after time limit"},
            institution_id=session.institution_id,
        )
    return closed


async def close_attendance_session(
    db: Session,
    session_id: int,
    institution_id: int,
    user_id: int = None,
):
    session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    _finalize_session_closure_sync(
        db=db,
        session=session,
        closed_at=utc_now(),
        user_id=user_id,
        action="ATTENDANCE_SESSION_CLOSED",
        details="Session manually closed by authorized staff",
    )

    await ws_manager.broadcast_attendance_update(
        session.id,
        {"type": "SESSION_CLOSED", "message": "Attendance session closed"},
        institution_id=session.institution_id,
    )
    return session


async def mark_student_attendance(
    db: Session,
    session_token: str,
    student_user_id: int,
    institution_id: int,
    device_token: str = None,
    device_secret: str = None,
    presence_code: str = None,
    user_agent: str = None,
    client_ip: str = None,
    now_ts: Optional[float] = None,
):
    # Reject static tokens and require signed 15-second rotating QR tokens
    if not session_token or not session_token.startswith("rot_"):
        raise HTTPException(
            status_code=400,
            detail="Invalid QR token format. Static session tokens are not accepted; scan the live rotating classroom QR.",
        )

    verified = verify_rotating_qr_token_details(
        session_token,
        window_seconds=settings.QR_ROTATION_SECONDS,
        max_skew_windows=settings.QR_CLOCK_SKEW_WINDOWS,
        boundary_grace_seconds=settings.QR_BOUNDARY_GRACE_SECONDS,
        now_ts=now_ts,
    )
    if not verified:
        raise HTTPException(status_code=400, detail="Rotating QR token has expired or is invalid.")

    session_id, token_window = verified
    session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()

    if not session:
        raise HTTPException(status_code=404, detail="Invalid or expired attendance session token.")

    if session.status != SessionStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="This attendance session is no longer active.")

    now = (
        datetime.datetime.fromtimestamp(now_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
        if now_ts is not None
        else utc_now()
    )
    if await auto_close_expired_session(db, session, now_dt=now):
        raise HTTPException(status_code=400, detail="This attendance session has expired.")

    student = db.query(Student).filter(
        Student.user_id == student_user_id,
        Student.institution_id == institution_id,
    ).first()
    if not student:
        raise HTTPException(status_code=403, detail="Only registered students can mark attendance.")

    lecture_class_id = session.scheduled_lecture.timetable_entry.class_id
    if student.class_id != lecture_class_id:
        raise HTTPException(status_code=403, detail="You are not enrolled in this class.")

    # -------------------------------------------------------------
    # Anti-Proxy Layer 1: Synchronized 15s Window Classroom Presence Code
    # -------------------------------------------------------------
    if getattr(session, "presence_challenge_required", True):
        win_row = db.query(SessionPresenceWindow).filter(
            SessionPresenceWindow.session_id == session.id,
            SessionPresenceWindow.institution_id == institution_id,
            SessionPresenceWindow.window_index == token_window,
        ).first()

        if not win_row:
            raise HTTPException(
                status_code=400,
                detail="Classroom presence window is unavailable or expired. Please scan the current classroom QR.",
            )

        # Ensure classroom presence code window has not expired beyond allowed grace/skew
        grace_seconds = max(
            settings.QR_BOUNDARY_GRACE_SECONDS,
            settings.QR_CLOCK_SKEW_WINDOWS * settings.QR_ROTATION_SECONDS,
        )
        skew_grace = datetime.timedelta(seconds=grace_seconds)
        if now > (win_row.expires_at + skew_grace):
            raise HTTPException(
                status_code=400,
                detail="Classroom presence challenge has expired. Please check the current code on the classroom display.",
            )

        if not presence_code or not verify_presence_code(presence_code, win_row.presence_code):
            db.add(AuditLog(
                institution_id=session.institution_id,
                user_id=student_user_id,
                action="SUSPICIOUS_PRESENCE_CHALLENGE_FAILED",
                entity="AttendanceSession",
                entity_id=str(session.id),
                details=f"Invalid classroom presence challenge entered for student {student.enrollment_no} (window {token_window})",
                ip_address=client_ip,
            ))
            db.commit()
            raise HTTPException(
                status_code=400,
                detail="Invalid classroom presence code. Please enter the code displayed on the classroom screen.",
            )

    # -------------------------------------------------------------
    # Anti-Proxy Layer 2: Trusted-Device Ownership Validation
    # -------------------------------------------------------------
    student_device = db.query(Device).filter(
        Device.institution_id == institution_id,
        Device.student_id == student.id,
        Device.status == DeviceStatus.ACTIVE.value,
    ).first()

    if not student_device:
        revoked = db.query(Device).filter(
            Device.institution_id == institution_id,
            Device.student_id == student.id,
            Device.status == DeviceStatus.REVOKED.value,
        ).first()
        if revoked:
            raise HTTPException(
                status_code=403,
                detail="Your previous trusted device registration was revoked. Please register your replacement phone.",
            )
        raise HTTPException(
            status_code=403,
            detail="No trusted phone registered for this student account. Please register your device before marking attendance.",
        )

    if not device_token:
        raise HTTPException(
            status_code=400,
            detail="Device identifier missing. Attendance requires your registered trusted phone.",
        )

    if device_token != student_device.device_token:
        db.add(AuditLog(
            institution_id=session.institution_id,
            user_id=student_user_id,
            action="UNTRUSTED_DEVICE_ATTENDANCE_BLOCKED",
            entity="AttendanceSession",
            entity_id=str(session.id),
            details=f"Device mismatch for student {student.enrollment_no}. Provided token does not match registered device.",
            ip_address=client_ip,
        ))
        db.commit()
        raise HTTPException(
            status_code=403,
            detail="Device mismatch: This device is not registered to your student account. Replacing your phone requires faculty authorization.",
        )

    if student_device.device_secret_hash:
        if not device_secret or not verify_device_secret(device_secret, student_device.device_secret_hash):
            db.add(AuditLog(
                institution_id=session.institution_id,
                user_id=student_user_id,
                action="DEVICE_SECRET_VERIFICATION_FAILED",
                entity="AttendanceSession",
                entity_id=str(session.id),
                details=f"Cryptographic device secret validation failed for student {student.enrollment_no}",
                ip_address=client_ip,
            ))
            db.commit()
            raise HTTPException(
                status_code=403,
                detail="Device authentication failed: Invalid device credential. Attendance rejected.",
            )
    else:
        raise HTTPException(
            status_code=403,
            detail="Device credential incomplete. Please request a device reset from faculty and re-register this phone.",
        )

    student_device.last_used_at = now
    device = student_device

    existing_student_record = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.student_id == student.id,
    ).first()
    if existing_student_record:
        return {
            "status": "ALREADY_RECORDED",
            "message": "Attendance already recorded for this lecture.",
            "record": {
                "student_name": student.user.full_name,
                "roll_no": student.roll_no,
                "status": existing_student_record.status,
                "timestamp": existing_student_record.timestamp.isoformat(),
            },
        }

    existing_device_record = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.device_id == device.id,
    ).first()
    if existing_device_record:
        if existing_device_record.student_id == student.id:
            return {
                "status": "ALREADY_RECORDED",
                "message": "Attendance already recorded for this lecture.",
                "record": {
                    "student_name": student.user.full_name,
                    "roll_no": student.roll_no,
                    "status": existing_device_record.status,
                    "timestamp": existing_device_record.timestamp.isoformat(),
                },
            }
        db.add(AuditLog(
            institution_id=session.institution_id,
            user_id=student_user_id,
            action="PROXY_ATTENDANCE_ATTEMPT",
            entity="AttendanceSession",
            entity_id=str(session.id),
            details=f"Device {device_token} already used by another student in session {session.id}.",
            ip_address=client_ip,
        ))
        db.commit()
        raise HTTPException(
            status_code=400,
            detail="This device has already been used for this attendance session.",
        )

    new_record = AttendanceRecord(
        institution_id=session.institution_id,
        session_id=session.id,
        student_id=student.id,
        device_id=device.id,
        timestamp=now,
        status=AttendanceStatus.PRESENT.value,
        source=AttendanceSource.QR_SCAN.value,
    )
    db.add(new_record)

    db.add(AuditLog(
        institution_id=session.institution_id,
        user_id=student_user_id,
        action="ATTENDANCE_MARKED_PRESENT",
        entity="AttendanceRecord",
        entity_id=str(student.id),
        details=f"Marked PRESENT via 15s rotating QR window {token_window}.",
    ))

    try:
        db.commit()
        db.refresh(new_record)
    except IntegrityError:
        db.rollback()
        existing_student_record = db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.student_id == student.id,
        ).first()
        if existing_student_record:
            return {
                "status": "ALREADY_RECORDED",
                "message": "Attendance already recorded for this lecture.",
                "record": {
                    "student_name": student.user.full_name,
                    "roll_no": student.roll_no,
                    "status": existing_student_record.status,
                    "timestamp": existing_student_record.timestamp.isoformat() if existing_student_record.timestamp else "-",
                },
            }
        existing_device_record = db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.device_id == device.id,
        ).first()
        if existing_device_record:
            if existing_device_record.student_id == student.id:
                return {
                    "status": "ALREADY_RECORDED",
                    "message": "Attendance already recorded for this lecture.",
                    "record": {
                        "student_name": student.user.full_name,
                        "roll_no": student.roll_no,
                        "status": existing_device_record.status,
                        "timestamp": existing_device_record.timestamp.isoformat() if existing_device_record.timestamp else "-",
                    },
                }
            raise HTTPException(status_code=400, detail="This device has already been used for this attendance session.")
        raise HTTPException(status_code=400, detail="Attendance conflict detected. Record already submitted.")

    total_students = db.query(Student).filter(
        Student.institution_id == institution_id,
        Student.class_id == lecture_class_id,
    ).count()
    present_count = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.status == AttendanceStatus.PRESENT.value,
    ).count()

    await ws_manager.broadcast_attendance_update(
        session.id,
        {
            "type": "STUDENT_SCANNED",
            "student": {
                "id": student.id,
                "roll_no": student.roll_no,
                "enrollment_no": student.enrollment_no,
                "name": student.user.full_name,
                "timestamp": new_record.timestamp.strftime("%H:%M:%S"),
                "status": "PRESENT",
            },
            "present_count": present_count,
            "total_students": total_students,
        },
        institution_id=session.institution_id,
    )

    return {
        "status": "SUCCESS",
        "message": "Attendance successfully recorded!",
        "device_token": device_token,
        "record": {
            "subject_name": session.scheduled_lecture.timetable_entry.subject.name,
            "subject_code": session.scheduled_lecture.timetable_entry.subject.code,
            "date": session.scheduled_lecture.date.isoformat(),
            "student_name": student.user.full_name,
            "roll_no": student.roll_no,
            "status": "PRESENT",
            "timestamp": new_record.timestamp.strftime("%H:%M:%S"),
        },
    }


async def edit_student_attendance(
    db: Session,
    session_id: int,
    institution_id: int,
    student_id: int,
    new_status: str,
    remarks: str = None,
    faculty_user_id: int = None,
):
    session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id,
        AttendanceSession.institution_id == institution_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    student_obj = db.query(Student).filter(
        Student.id == student_id,
        Student.institution_id == institution_id,
    ).first()
    if not student_obj:
        raise HTTPException(status_code=404, detail="Student not found in this institution")

    record = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session_id,
        AttendanceRecord.student_id == student_id,
    ).first()

    if not record:
        record = AttendanceRecord(
            institution_id=session.institution_id,
            session_id=session_id,
            student_id=student_id,
            device_id=None,
            status=new_status,
            source=AttendanceSource.MANUAL_FACULTY.value,
            remarks=remarks or "Manual edit by faculty",
        )
        db.add(record)
    else:
        record.status = new_status
        record.source = AttendanceSource.MANUAL_FACULTY.value
        record.remarks = remarks or "Manual edit by faculty"

    db.add(AuditLog(
        institution_id=session.institution_id,
        user_id=faculty_user_id,
        action="ATTENDANCE_MODIFIED",
        entity="AttendanceRecord",
        entity_id=str(student_id),
        details=f"Status set to {new_status}. Remarks: {remarks}",
    ))
    db.commit()
    db.refresh(record)

    total_students = db.query(Student).filter(
        Student.institution_id == institution_id,
        Student.class_id == session.scheduled_lecture.timetable_entry.class_id,
    ).count()
    present_count = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.status == AttendanceStatus.PRESENT.value,
    ).count()

    await ws_manager.broadcast_attendance_update(
        session.id,
        {
            "type": "ATTENDANCE_MODIFIED",
            "student_id": student_id,
            "new_status": new_status,
            "present_count": present_count,
            "total_students": total_students,
        },
        institution_id=session.institution_id,
    )
    return record
