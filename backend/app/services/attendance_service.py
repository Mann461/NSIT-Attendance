import datetime
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException, status

from app.database import utc_now
from app.models.schema import (
    ScheduledLecture, LectureStatus, AttendanceSession, SessionStatus,
    AttendanceRecord, AttendanceStatus, AttendanceSource, Student, Device,
    DeviceStatus, AuditLog, Class
)
from app.auth.security import (
    generate_secure_session_token, generate_device_token, verify_rotating_qr_token,
    generate_presence_code, verify_presence_code, verify_device_secret
)
from app.websocket.manager import ws_manager

async def confirm_lecture(
    db: Session,
    lecture_id: int,
    institution_id: int,
    status_str: str,
    cancel_reason: str = None,
    rescheduled_date_str: str = None,
    rescheduled_start_str: str = None,
    rescheduled_end_str: str = None,
    user_id: int = None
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

    # Audit log
    audit = AuditLog(
        institution_id=lecture.institution_id,
        user_id=user_id,
        action=f"LECTURE_{status_str}",
        entity="ScheduledLecture",
        entity_id=str(lecture.id),
        details=f"Status set to {status_str}. Reason: {cancel_reason or 'N/A'}"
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
    presence_code = generate_presence_code(4)
    presence_expires = now + datetime.timedelta(minutes=duration_minutes)

    # Check if session already exists
    if lecture.attendance_session:
        session = lecture.attendance_session
        session.status = SessionStatus.ACTIVE.value
        session.opened_at = now
        session.duration_minutes = duration_minutes
        session.presence_code = presence_code
        session.presence_code_expires_at = presence_expires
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
            presence_code=presence_code,
            presence_code_expires_at=presence_expires,
            presence_challenge_required=True
        )
        db.add(session)

    lecture.status = LectureStatus.ACTIVE.value

    audit = AuditLog(
        institution_id=lecture.institution_id,
        user_id=user_id,
        action="ATTENDANCE_SESSION_STARTED",
        entity="AttendanceSession",
        entity_id=str(session.id if session.id else "new"),
        details=f"Duration: {duration_minutes} mins; Classroom Code generated"
    )
    db.add(audit)
    db.commit()
    db.refresh(session)
    db.refresh(lecture)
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

    now = utc_now()
    new_code = generate_presence_code(4)
    session.presence_code = new_code
    session.presence_code_expires_at = now + datetime.timedelta(minutes=session.duration_minutes)

    audit = AuditLog(
        institution_id=session.institution_id,
        user_id=user_id,
        action="PRESENCE_CODE_ROTATED",
        entity="AttendanceSession",
        entity_id=str(session.id),
        details="Rotated classroom presence challenge code"
    )
    db.add(audit)
    db.commit()
    db.refresh(session)

    await ws_manager.broadcast_attendance_update(session.id, {
        "type": "PRESENCE_CODE_ROTATED",
        "presence_code": new_code
    })
    return session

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

    session.status = SessionStatus.CLOSED.value
    session.closed_at = utc_now()
    
    lecture = session.scheduled_lecture
    lecture.status = LectureStatus.COMPLETED.value

    # Auto-fill ABSENT records for students who didn't scan
    class_id = lecture.timetable_entry.class_id
    students = db.query(Student).filter(Student.class_id == class_id).all()
    
    existing_records = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session.id).all()
    existing_student_ids = {r.student_id for r in existing_records}

    for student in students:
        if student.id not in existing_student_ids:
            absent_record = AttendanceRecord(
                institution_id=session.institution_id,
                session_id=session.id,
                student_id=student.id,
                device_id=None,
                status=AttendanceStatus.ABSENT.value,
                source=AttendanceSource.MANUAL_FACULTY.value,
                remarks="Auto-marked absent on session close"
            )
            db.add(absent_record)

    audit = AuditLog(
        institution_id=session.institution_id,
        user_id=user_id,
        action="ATTENDANCE_SESSION_CLOSED",
        entity="AttendanceSession",
        entity_id=str(session.id),
        details="Session manually/automatically closed"
    )
    db.add(audit)
    db.commit()

    # Broadcast WebSocket update
    await ws_manager.broadcast_attendance_update(session.id, {
        "type": "SESSION_CLOSED",
        "message": "Attendance session closed"
    })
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
    client_ip: str = None
):
    session = None
    if session_token.startswith("rot_"):
        session_id = verify_rotating_qr_token(session_token)
        if not session_id:
            raise HTTPException(status_code=400, detail="Rotating QR token has expired or is invalid.")
        session = db.query(AttendanceSession).filter(
            AttendanceSession.id == session_id,
            AttendanceSession.institution_id == institution_id,
        ).first()
    else:
        session = db.query(AttendanceSession).filter(
            AttendanceSession.token == session_token,
            AttendanceSession.institution_id == institution_id,
        ).first()

    if not session:
        raise HTTPException(status_code=404, detail="Invalid or expired attendance session token.")

    # Check if session is closed/expired
    if session.status != SessionStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="This attendance session is no longer active.")

    # Check timer expiration
    now = utc_now()
    expires_at = session.opened_at + datetime.timedelta(minutes=session.duration_minutes)
    if now > expires_at:
        session.status = SessionStatus.EXPIRED.value
        db.commit()
        raise HTTPException(status_code=400, detail="This attendance session has expired.")

    # Fetch student profile scoped to active institution
    student = db.query(Student).filter(
        Student.user_id == student_user_id,
        Student.institution_id == institution_id,
    ).first()
    if not student:
        raise HTTPException(status_code=403, detail="Only registered students can mark attendance.")

    # Ensure student belongs to the class
    lecture_class_id = session.scheduled_lecture.timetable_entry.class_id
    if student.class_id != lecture_class_id:
        raise HTTPException(status_code=403, detail="You are not enrolled in this class.")

    # -------------------------------------------------------------
    # Anti-Proxy Layer 1: Classroom Presence Challenge Validation
    # -------------------------------------------------------------
    if session.presence_code and getattr(session, "presence_challenge_required", True):
        # Check expiration
        if session.presence_code_expires_at and now > session.presence_code_expires_at:
            raise HTTPException(
                status_code=400,
                detail="Classroom presence challenge has expired. Please check the current code on the classroom display."
            )
        # Verify presence challenge timing-safe
        if not presence_code or not verify_presence_code(presence_code, session.presence_code):
            audit = AuditLog(
                institution_id=session.institution_id,
                user_id=student_user_id,
                action="SUSPICIOUS_PRESENCE_CHALLENGE_FAILED",
                entity="AttendanceSession",
                entity_id=str(session.id),
                details=f"Invalid classroom presence challenge entered for student {student.enrollment_no}",
                ip_address=client_ip
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=400,
                detail="Invalid classroom presence code. Please enter the code displayed on the classroom screen."
            )

    # -------------------------------------------------------------
    # Anti-Proxy Layer 2: Trusted-Device Ownership Validation
    # -------------------------------------------------------------
    student_device = db.query(Device).filter(
        Device.student_id == student.id,
        Device.status == DeviceStatus.ACTIVE.value
    ).first()

    if not student_device:
        revoked = db.query(Device).filter(
            Device.student_id == student.id,
            Device.status == DeviceStatus.REVOKED.value
        ).first()
        if revoked:
            raise HTTPException(
                status_code=403,
                detail="Your previous trusted device registration was revoked. Please register your replacement phone."
            )
        raise HTTPException(
            status_code=403,
            detail="No trusted phone registered for this student account. Please register your device before marking attendance."
        )

    if not device_token:
        raise HTTPException(
            status_code=400,
            detail="Device identifier missing. Attendance requires your registered trusted phone."
        )

    # Verify device_token matches student's registered active device
    if device_token != student_device.device_token:
        audit = AuditLog(
            institution_id=session.institution_id,
            user_id=student_user_id,
            action="UNTRUSTED_DEVICE_ATTENDANCE_BLOCKED",
            entity="AttendanceSession",
            entity_id=str(session.id),
            details=f"Device mismatch for student {student.enrollment_no}. Provided token does not match registered device.",
            ip_address=client_ip
        )
        db.add(audit)
        db.commit()
        raise HTTPException(
            status_code=403,
            detail="Device mismatch: This device is not registered to your student account. Replacing your phone requires faculty authorization."
        )

    # Verify cryptographic secret if device was bound with secret
    if student_device.device_secret_hash:
        if not device_secret or not verify_device_secret(device_secret, student_device.device_secret_hash):
            audit = AuditLog(
                institution_id=session.institution_id,
                user_id=student_user_id,
                action="DEVICE_SECRET_VERIFICATION_FAILED",
                entity="AttendanceSession",
                entity_id=str(session.id),
                details=f"Cryptographic device secret validation failed for student {student.enrollment_no}",
                ip_address=client_ip
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=403,
                detail="Device authentication failed: Invalid device credential. Attendance rejected."
            )

    student_device.last_used_at = now
    device = student_device

    # Check 1: Has student already marked attendance for this session?
    existing_student_record = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.student_id == student.id
    ).first()

    if existing_student_record:
        return {
            "status": "ALREADY_RECORDED",
            "message": "Attendance already recorded for this lecture.",
            "record": {
                "student_name": student.user.full_name,
                "roll_no": student.roll_no,
                "status": existing_student_record.status,
                "timestamp": existing_student_record.timestamp.isoformat()
            }
        }

    # Check 2: Has this device already been used for this session?
    existing_device_record = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.device_id == device.id
    ).first()

    if existing_device_record:
        # Audit log proxy attempt
        audit = AuditLog(
            institution_id=session.institution_id,
            user_id=student_user_id,
            action="PROXY_ATTENDANCE_ATTEMPT",
            entity="AttendanceSession",
            entity_id=str(session.id),
            details=f"Device {device_token} already used by another student in session {session.id}.",
            ip_address=client_ip
        )
        db.add(audit)
        db.commit()
        raise HTTPException(
            status_code=400,
            detail="This device has already been used for this attendance session."
        )

    # Insert AttendanceRecord
    new_record = AttendanceRecord(
        institution_id=session.institution_id,
        session_id=session.id,
        student_id=student.id,
        device_id=device.id,
        timestamp=now,
        status=AttendanceStatus.PRESENT.value,
        source=AttendanceSource.QR_SCAN.value
    )
    db.add(new_record)

    # Audit log
    audit = AuditLog(
        institution_id=session.institution_id,
        user_id=student_user_id,
        action="ATTENDANCE_MARKED_PRESENT",
        entity="AttendanceRecord",
        entity_id=str(student.id),
        details=f"Marked PRESENT via QR token."
    )
    db.add(audit)

    # FIX 3: Catch IntegrityError to gracefully handle race conditions
    try:
        db.commit()
        db.refresh(new_record)
    except IntegrityError:
        db.rollback()
        # Race condition: determine whether student or device caused constraint violation
        existing_student_record = db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.student_id == student.id
        ).first()

        if existing_student_record:
            return {
                "status": "ALREADY_RECORDED",
                "message": "Attendance already recorded for this lecture.",
                "record": {
                    "student_name": student.user.full_name,
                    "roll_no": student.roll_no,
                    "status": existing_student_record.status,
                    "timestamp": existing_student_record.timestamp.isoformat() if existing_student_record.timestamp else "-"
                }
            }

        existing_device_record = db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.device_id == device.id
        ).first()

        if existing_device_record:
            raise HTTPException(
                status_code=400,
                detail="This device has already been used for this attendance session."
            )

        raise HTTPException(
            status_code=400,
            detail="Attendance conflict detected. Record already submitted."
        )

    # Broadcast update to faculty dashboard WebSockets
    total_students = db.query(Student).filter(Student.class_id == lecture_class_id).count()
    present_count = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.status == AttendanceStatus.PRESENT.value
    ).count()

    await ws_manager.broadcast_attendance_update(session.id, {
        "type": "STUDENT_SCANNED",
        "student": {
            "id": student.id,
            "roll_no": student.roll_no,
            "enrollment_no": student.enrollment_no,
            "name": student.user.full_name,
            "timestamp": new_record.timestamp.strftime("%H:%M:%S"),
            "status": "PRESENT"
        },
        "present_count": present_count,
        "total_students": total_students
    })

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
            "timestamp": new_record.timestamp.strftime("%H:%M:%S")
        }
    }

async def edit_student_attendance(
    db: Session,
    session_id: int,
    institution_id: int,
    student_id: int,
    new_status: str,
    remarks: str = None,
    faculty_user_id: int = None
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
        AttendanceRecord.student_id == student_id
    ).first()

    if not record:
        record = AttendanceRecord(
            institution_id=session.institution_id,
            session_id=session_id,
            student_id=student_id,
            device_id=None,
            status=new_status,
            source=AttendanceSource.MANUAL_FACULTY.value,
            remarks=remarks or "Manual edit by faculty"
        )
        db.add(record)
    else:
        record.status = new_status
        record.source = AttendanceSource.MANUAL_FACULTY.value
        record.remarks = remarks or "Manual edit by faculty"

    audit = AuditLog(
        institution_id=session.institution_id,
        user_id=faculty_user_id,
        action="ATTENDANCE_MODIFIED",
        entity="AttendanceRecord",
        entity_id=str(student_id),
        details=f"Status set to {new_status}. Remarks: {remarks}"
    )
    db.add(audit)
    db.commit()
    db.refresh(record)

    # Broadcast WS update
    total_students = db.query(Student).filter(Student.class_id == session.scheduled_lecture.timetable_entry.class_id).count()
    present_count = db.query(AttendanceRecord).filter(
        AttendanceRecord.session_id == session.id,
        AttendanceRecord.status == AttendanceStatus.PRESENT.value
    ).count()

    await ws_manager.broadcast_attendance_update(session.id, {
        "type": "ATTENDANCE_MODIFIED",
        "student_id": student_id,
        "new_status": new_status,
        "present_count": present_count,
        "total_students": total_students
    })

    return record
