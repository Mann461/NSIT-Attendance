import asyncio
import concurrent.futures
import datetime
import os
import secrets
import sys
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.main import app
from app.database import SessionLocal, utc_now
from app.models.schema import (
    Student, Device, DeviceStatus, DeviceResetLog,
    ScheduledLecture, TimetableEntry, AttendanceSession, AttendanceRecord,
    SessionStatus, LectureStatus,
)
from app.auth.security import (
    generate_rotating_qr_token, verify_rotating_qr_token_details, get_qr_window_info,
)
from app.services.attendance_service import (
    get_faculty_live_qr_payload, mark_student_attendance,
)
from app.services.rate_limiter import attendance_rate_limiter, auth_rate_limiter

client = TestClient(app)


def _login(email_or_enroll: str, password: str) -> dict:
    auth_rate_limiter.reset()
    r = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": email_or_enroll,
        "password": password,
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _create_session_for_sync_test():
    db = SessionLocal()
    try:
        tt = db.query(TimetableEntry).filter(TimetableEntry.institution_id == 1).first()
        lec = ScheduledLecture(
            institution_id=1,
            timetable_id=tt.id,
            date=utc_now().date(),
            scheduled_start=datetime.time(10, 0),
            scheduled_end=datetime.time(11, 0),
            lecture_number=1,
            status=LectureStatus.ACTIVE.value,
        )
        db.add(lec)
        db.flush()
        sess = AttendanceSession(
            institution_id=1,
            scheduled_lecture_id=lec.id,
            token=f"sec_tok_static_{secrets.token_hex(12)}",
            status=SessionStatus.ACTIVE.value,
            opened_at=utc_now() - datetime.timedelta(minutes=2),
            duration_minutes=60,
            presence_challenge_required=True,
        )
        db.add(sess)
        db.commit()
        db.refresh(sess)
        return sess.id, sess.token
    finally:
        db.close()


def _ensure_trusted_device(roll_no: str) -> tuple[int, int, str, str]:
    db = SessionLocal()
    try:
        stu = db.query(Student).filter(Student.institution_id == 1, Student.roll_no == roll_no).first()
        dev_ids = [d.id for d in db.query(Device.id).filter(Device.student_id == stu.id).all()]
        if dev_ids:
            db.query(AttendanceRecord).filter(AttendanceRecord.device_id.in_(dev_ids)).update(
                {AttendanceRecord.device_id: None}, synchronize_session=False
            )
        db.query(DeviceResetLog).filter(DeviceResetLog.student_id == stu.id).delete(synchronize_session=False)
        db.query(Device).filter(Device.student_id == stu.id).delete(synchronize_session=False)
        db.commit()

        hdr = _login(stu.user.email, "Student@123")
        dev_tok = f"dev_sync_{roll_no}_{secrets.token_hex(4)}"
        r = client.post("/api/v1/devices/register", json={"device_token": dev_tok}, headers=hdr)
        assert r.status_code == 200, r.text
        return stu.id, stu.user_id, dev_tok, r.json()["device_secret"]
    finally:
        db.close()


def test_15_second_window_calculation_and_endpoint_permissions():
    w1 = get_qr_window_info(15, now_ts=1700000010.0)
    w2 = get_qr_window_info(15, now_ts=1700000024.0)
    w3 = get_qr_window_info(15, now_ts=1700000025.0)
    assert w1["window_index"] == w2["window_index"]
    assert w3["window_index"] == w1["window_index"] + 1
    assert w3["seconds_remaining"] == 15

    sess_id, static_tok = _create_session_for_sync_test()

    # Students MUST NOT access faculty rotating-token endpoint or see presence_code in details
    stu_hdr = _login("251943004012", "Student@123")
    r_forbid = client.get(f"/api/v1/attendance/session/{sess_id}/rotating-token", headers=stu_hdr)
    assert r_forbid.status_code == 403

    r_stu_det = client.get(f"/api/v1/attendance/session/{sess_id}/details", headers=stu_hdr)
    assert r_stu_det.status_code == 200
    assert r_stu_det.json().get("presence_code") is None
    assert r_stu_det.json().get("rotating_token") is None

    # Faculty CAN retrieve live synchronized QR + presence code
    fac_hdr = _login("akash.thakkar@nsit.ac.in", "Faculty@123")
    r_fac = client.get(f"/api/v1/attendance/session/{sess_id}/rotating-token", headers=fac_hdr)
    assert r_fac.status_code == 200
    data = r_fac.json()
    assert data["window_seconds"] == 15
    assert data["rotating_token"].startswith(f"rot_{sess_id}_")
    assert len(data["presence_code"]) == 4

    # Static session token MUST be rejected by attendance/mark
    _, _, dev_tok, dev_sec = _ensure_trusted_device("012")
    attendance_rate_limiter.reset()
    r_static = client.post("/api/v1/attendance/mark", json={
        "session_token": static_tok,
        "device_token": dev_tok,
        "device_secret": dev_sec,
        "presence_code": data["presence_code"],
    }, headers=stu_hdr)
    assert r_static.status_code == 400
    assert "Static session tokens are not accepted" in r_static.json()["detail"]


def test_deterministic_boundary_sync_and_cross_window_rejection():
    sess_id, _ = _create_session_for_sync_test()
    _, stu_uid_a, dev_tok_a, dev_sec_a = _ensure_trusted_device("013")
    _, stu_uid_b, dev_tok_b, dev_sec_b = _ensure_trusted_device("014")

    # Align deterministic timestamps to exact 15s boundary around current real time
    base_now = int(utc_now().replace(tzinfo=datetime.timezone.utc).timestamp())
    w1_ts = float((base_now // 15) * 15 + 14)   # 1s before boundary
    w2_ts = w1_ts + 1.0                          # exact next 15s boundary

    db = SessionLocal()
    try:
        p1 = asyncio.run(get_faculty_live_qr_payload(db, sess_id, 1, now_ts=w1_ts))
        p2 = asyncio.run(get_faculty_live_qr_payload(db, sess_id, 1, now_ts=w2_ts))

        assert p2["window_index"] == p1["window_index"] + 1
        assert p1["rotating_token"] != p2["rotating_token"]

        # 1. Valid QR from W1 + code from W2 at time W2 -> REJECTED (Cross-window mismatch)
        with pytest.raises(HTTPException) as exc1:
            asyncio.run(mark_student_attendance(
                db=db,
                session_token=p1["rotating_token"],
                student_user_id=stu_uid_a,
                institution_id=1,
                device_token=dev_tok_a,
                device_secret=dev_sec_a,
                presence_code=p2["presence_code"],
                now_ts=w2_ts,
            ))
        assert exc1.value.status_code == 400

        # 1b. W1 QR + W1 code at w2_ts + 5s (outside 3s grace policy) -> REJECTED
        with pytest.raises(HTTPException) as exc1b:
            asyncio.run(mark_student_attendance(
                db=db,
                session_token=p1["rotating_token"],
                student_user_id=stu_uid_a,
                institution_id=1,
                device_token=dev_tok_a,
                device_secret=dev_sec_a,
                presence_code=p1["presence_code"],
                now_ts=w2_ts + 5.0,
            ))
        assert exc1b.value.status_code == 400

        # 1c. W1 QR + W1 code at w2_ts + 1s (inside 3s boundary grace) -> ACCEPTED
        ok_grace = asyncio.run(mark_student_attendance(
            db=db,
            session_token=p1["rotating_token"],
            student_user_id=stu_uid_a,
            institution_id=1,
            device_token=dev_tok_a,
            device_secret=dev_sec_a,
            presence_code=p1["presence_code"],
            now_ts=w2_ts + 1.0,
        ))
        assert ok_grace["status"] == "SUCCESS"

        # 2. Valid QR from W2 + old code from W1 at time W2 -> REJECTED (Code mismatch)
        if p1["presence_code"] != p2["presence_code"]:
            with pytest.raises(HTTPException) as exc2:
                asyncio.run(mark_student_attendance(
                    db=db,
                    session_token=p2["rotating_token"],
                    student_user_id=stu_uid_a,
                    institution_id=1,
                    device_token=dev_tok_a,
                    device_secret=dev_sec_a,
                    presence_code=p1["presence_code"],
                    now_ts=w2_ts,
                ))
            assert exc2.value.status_code == 400

        # 3. Wrong session QR rejected
        wrong_qr = generate_rotating_qr_token(sess_id + 9999, 15, now_ts=w2_ts)
        with pytest.raises(HTTPException) as exc3:
            asyncio.run(mark_student_attendance(
                db=db,
                session_token=wrong_qr,
                student_user_id=stu_uid_a,
                institution_id=1,
                device_token=dev_tok_a,
                device_secret=dev_sec_a,
                presence_code=p2["presence_code"],
                now_ts=w2_ts,
            ))
        assert exc3.value.status_code == 404

        # 4. Valid synchronized QR + code for W2 ACCEPTED
        ok = asyncio.run(mark_student_attendance(
            db=db,
            session_token=p2["rotating_token"],
            student_user_id=stu_uid_b,
            institution_id=1,
            device_token=dev_tok_b,
            device_secret=dev_sec_b,
            presence_code=p2["presence_code"],
            now_ts=w2_ts,
        ))
        assert ok["status"] == "SUCCESS"
    finally:
        db.close()


def test_concurrent_window_generation_is_consistent_across_instances():
    sess_id, _ = _create_session_for_sync_test()
    base_now = float((int(utc_now().replace(tzinfo=datetime.timezone.utc).timestamp()) // 15) * 15 + 3)

    def fetch_worker(_):
        db = SessionLocal()
        try:
            return asyncio.run(get_faculty_live_qr_payload(db, sess_id, 1, now_ts=base_now))
        finally:
            db.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        results = list(ex.map(fetch_worker, range(8)))

    codes = {r["presence_code"] for r in results}
    tokens = {r["rotating_token"] for r in results}
    windows = {r["window_index"] for r in results}
    assert len(codes) == 1, f"Concurrent requests generated divergent codes: {codes}"
    assert len(tokens) == 1
    assert len(windows) == 1


def test_session_auto_closes_after_5_minutes():
    sess_id, _ = _create_session_for_sync_test()
    db = SessionLocal()
    try:
        sess = db.query(AttendanceSession).filter(AttendanceSession.id == sess_id).first()
        lec_id = sess.scheduled_lecture_id
        sess.duration_minutes = 5
        sess.opened_at = utc_now() - datetime.timedelta(minutes=5, seconds=2)
        db.commit()

        # Calling live QR payload after 5 minutes triggers automatic CLOSED transition
        with pytest.raises(HTTPException) as exc:
            asyncio.run(get_faculty_live_qr_payload(db, sess_id, 1))
        assert exc.value.status_code == 400

        db.refresh(sess)
        lec = db.query(ScheduledLecture).filter(ScheduledLecture.id == lec_id).first()
        assert sess.status == "CLOSED"
        assert sess.closed_at is not None
        assert lec is not None and lec.status == "COMPLETED"
    finally:
        db.close()
