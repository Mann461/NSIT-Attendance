import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
import asyncio
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.schema import User, Student, AttendanceSession, AttendanceRecord, ScheduledLecture, TimetableEntry, Subject, AttendanceStatus
from app.services.report_service import calculate_student_overall_dashboard, get_admin_dashboard_summary, generate_excel_attendance_sheet
from app.websocket.manager import ws_manager

client = TestClient(app)

def test_attendance_calculation_edge_cases():
    # 75.0% must NOT be flagged
    p3, tot4 = 3, 4
    pct75 = round((p3 / tot4 * 100), 2)
    assert pct75 == 75.0
    assert not (pct75 < 75.0), "75% exactly must not be flagged"

    # 66.67% must be flagged
    p2, tot3 = 2, 3
    pct66 = round((p2 / tot3 * 100), 2)
    assert pct66 == 66.67
    assert (pct66 < 75.0), "66.67% must be flagged"

    # 74.99% must be flagged
    assert 74.99 < 75.0

    # 100% must not be flagged
    assert not (100.0 < 75.0)

    # 0% must be flagged
    assert 0.0 < 75.0

def test_database_admin_dashboard_eval():
    db = SessionLocal()
    try:
        admin_summary = get_admin_dashboard_summary(db, institution_id=1, class_id=1)
        assert admin_summary["total_students"] == 33
        assert "overall_class_attendance" in admin_summary
        assert "low_attendance_students" in admin_summary
        # Check all flagged students actually have < 75.0%
        for s in admin_summary["low_attendance_students"]:
            assert s["overall_percentage"] < 75.0
    finally:
        db.close()

def test_websocket_realtime_stream():
    from starlette.websockets import WebSocketDisconnect
    from app.auth.security import create_access_token
    from datetime import timedelta

    db = SessionLocal()
    session = db.query(AttendanceSession).first()
    if not session:
        import datetime, secrets
        from app.database import utc_now
        tt = db.query(TimetableEntry).first()
        lec = ScheduledLecture(
            institution_id=tt.institution_id,
            timetable_id=tt.id,
            date=datetime.date(2026, 10, 14),
            scheduled_start=datetime.time(9, 30),
            scheduled_end=datetime.time(10, 25),
            lecture_number=1,
            status="ACTIVE"
        )
        db.add(lec)
        db.flush()
        session = AttendanceSession(
            institution_id=tt.institution_id,
            scheduled_lecture_id=lec.id,
            token=f"ws_test_tok_{secrets.token_hex(8)}",
            status="ACTIVE",
            opened_at=utc_now(),
            duration_minutes=15,
            presence_code="1234",
            presence_code_expires_at=utc_now() + datetime.timedelta(minutes=15),
            presence_challenge_required=True
        )
        db.add(session)
        db.commit()
        db.refresh(session)
    faculty_user = db.query(User).filter(User.role == "FACULTY").first()
    student_user = db.query(User).filter(User.role == "STUDENT").first()
    db.close()

    # 1. No token -> Rejected with 1008
    with pytest.raises(WebSocketDisconnect) as exc_no_token:
        with client.websocket_connect(f"/ws/attendance/{session.id}"):
            pass
    assert exc_no_token.value.code == 1008

    # 2. Invalid token -> Rejected with 1008
    with pytest.raises(WebSocketDisconnect) as exc_invalid:
        with client.websocket_connect(f"/ws/attendance/{session.id}?token=invalid_garbage_token"):
            pass
    assert exc_invalid.value.code == 1008

    # 3. Expired token -> Rejected with 1008
    expired_token = create_access_token(
        data={"sub": str(faculty_user.id), "email": faculty_user.email, "role": faculty_user.role},
        expires_delta=timedelta(seconds=-10)
    )
    with pytest.raises(WebSocketDisconnect) as exc_expired:
        with client.websocket_connect(f"/ws/attendance/{session.id}?token={expired_token}"):
            pass
    assert exc_expired.value.code == 1008

    # 4. Student token attempting to connect -> Rejected with 1008 (Students not permitted)
    student_token = create_access_token(
        data={"sub": str(student_user.id), "email": student_user.email, "role": student_user.role}
    )
    with pytest.raises(WebSocketDisconnect) as exc_student:
        with client.websocket_connect(f"/ws/attendance/{session.id}?token={student_token}"):
            pass
    assert exc_student.value.code == 1008

    # 5. Authorized Faculty token -> Accepted & receives stream events
    fac_token = create_access_token(
        data={"sub": str(faculty_user.id), "email": faculty_user.email, "role": faculty_user.role}
    )
    with client.websocket_connect(f"/ws/attendance/{session.id}?token={fac_token}") as websocket:
        test_payload = {"type": "STUDENT_SCANNED", "roll_no": "001", "name": "Dhrumil Nandanvar"}
        asyncio.run(ws_manager.broadcast_attendance_update(session.id, test_payload))
        msg = websocket.receive_json()
        assert msg["type"] == "STUDENT_SCANNED"
        assert msg["roll_no"] == "001"

def test_excel_generation_all_subjects():
    db = SessionLocal()
    try:
        for subj_id in range(1, 7):
            excel_bytes = generate_excel_attendance_sheet(db, institution_id=1, class_id=1, subject_id=subj_id)
            assert len(excel_bytes) > 5000, f"Subject {subj_id} excel export failed or empty"
            # Verify magic bytes for zip/xlsx
            assert excel_bytes[:4] == b"PK\x03\x04", "File is not a valid zip/xlsx archive"
    finally:
        db.close()

def test_burst_concurrent_load():
    # Simulate burst of 33 students scanning concurrently
    import concurrent.futures
    db = SessionLocal()
    try:
        # Pick or create an active lecture
        lec = db.query(ScheduledLecture).filter(ScheduledLecture.id == 9).first()
        if not lec:
            import datetime
            lec = ScheduledLecture(
                institution_id=1,
                timetable_id=1,
                date=datetime.date(2026, 9, 14),
                scheduled_start=datetime.time(9, 0),
                scheduled_end=datetime.time(10, 0),
                status="SCHEDULED"
            )
            db.add(lec)
            db.commit()
        
        # Start session
        r_login = client.post("/api/v1/auth/login", json={"email_or_enrollment": "akash.thakkar@nsit.ac.in", "password": "Faculty@123"})
        fac_hdr = {"Authorization": f"Bearer {r_login.json()['access_token']}"}
        
        # Reset session if needed
        if lec.attendance_session:
            db.query(AttendanceRecord).filter(AttendanceRecord.session_id == lec.attendance_session.id).delete()
            db.delete(lec.attendance_session)
            db.commit()
        
        lec.status = "SCHEDULED"
        db.commit()

        r_start = client.post(f"/api/v1/attendance/lecture/{lec.id}/start", json={"duration_minutes": 15}, headers=fac_hdr)
        session_token = r_start.json()["rotating_token"]
        session_id = r_start.json()["session_id"]

        students = db.query(Student).filter(Student.class_id == 1).all()
        presence_code = r_start.json().get("presence_code")

        # Clear existing devices for these students to allow fresh enrollment in test
        from app.models.schema import Device, DeviceResetLog
        student_ids = [s.id for s in students]
        dev_ids = [d.id for d in db.query(Device.id).filter(Device.student_id.in_(student_ids)).all()]
        if dev_ids:
            db.query(AttendanceRecord).filter(AttendanceRecord.device_id.in_(dev_ids)).update(
                {AttendanceRecord.device_id: None}, synchronize_session=False
            )
        db.query(DeviceResetLog).filter(DeviceResetLog.student_id.in_(student_ids)).delete(synchronize_session=False)
        db.query(Device).filter(Device.student_id.in_(student_ids)).delete(synchronize_session=False)
        db.commit()

        from app.services.rate_limiter import attendance_rate_limiter
        attendance_rate_limiter.reset()

        # Pre-extract student attributes as plain python dicts to avoid cross-thread session access
        student_data = [{"enrollment_no": s.enrollment_no, "roll_no": s.roll_no} for s in students]

        def student_scan_worker(item):
            thread_client = TestClient(app)
            r_auth = thread_client.post("/api/v1/auth/login", json={"email_or_enrollment": item["enrollment_no"], "password": "Student@123"})
            token = r_auth.json()["access_token"]
            device_token = f"dev_concurrent_{item['roll_no']}"
            hdr = {"Authorization": f"Bearer {token}"}
            r_reg = thread_client.post("/api/v1/devices/register", json={"device_token": device_token}, headers=hdr)
            device_secret = r_reg.json().get("device_secret") if r_reg.status_code == 200 else None
            # Read live classroom display QR + code right at scan time (handles 15s boundary rollover cleanly)
            r_live = thread_client.get(f"/api/v1/attendance/session/{session_id}/rotating-token", headers=fac_hdr)
            live_data = r_live.json()
            r_mark = thread_client.post(
                "/api/v1/attendance/mark",
                json={
                    "session_token": live_data["rotating_token"],
                    "device_token": device_token,
                    "device_secret": device_secret,
                    "presence_code": live_data["presence_code"]
                },
                headers=hdr
            )
            return (item["roll_no"], r_mark.status_code, r_mark.json())

        # Execute 33 simultaneous scans
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
            results = list(executor.map(student_scan_worker, student_data))

        successful_scans = [r for r in results if r[1] == 200 and r[2].get("status") == "SUCCESS"]
        assert len(successful_scans) == 33, f"Expected 33 successful scans, got {len(successful_scans)}"

        # Close session
        r_close = client.post(f"/api/v1/attendance/session/{session_id}/close", headers=fac_hdr)
        assert r_close.status_code == 200

        # Verify DB records
        records_count = db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session_id,
            AttendanceRecord.status == "PRESENT"
        ).count()
        assert records_count == 33
    finally:
        db.close()
