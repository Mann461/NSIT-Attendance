"""
Real performance and scalability benchmark for SmartAttend Multi-Tenant SaaS.
Seeds isolated institutions at 500, 5,000, and 20,000 scale tiers and measures
API/database latency, 15s QR/presence generation, concurrent scan throughput,
bulk CSV onboarding throughput, and Excel report export time.
"""

import io
import os
import sys
import time
import tempfile
import statistics
import datetime
import concurrent.futures

os.environ.setdefault("SECRET_KEY", "benchmark_secret_key_for_local_perf_eval_minimum_32chars")
os.environ.setdefault("ENVIRONMENT", "development")

# Use an isolated temporary SQLite database for reproducible scale benchmarking
tmp_dir = tempfile.mkdtemp(prefix="smartattend_bench_")
BENCH_DB_PATH = os.path.join(tmp_dir, "benchmark.db")
os.environ["DATABASE_URL"] = f"sqlite:///{BENCH_DB_PATH}"

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from fastapi.testclient import TestClient  # noqa: E402
from app.database import Base, engine, SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.auth.security import (  # noqa: E402
    hash_password,
    create_access_token,
    generate_rotating_qr_token,
    get_qr_window_info,
    generate_device_secret,
    hash_device_secret,
)
from app.models.schema import (  # noqa: E402
    Institution, InstitutionSettings, InstitutionStatus,
    User, InstitutionMembership, MembershipRole, MembershipStatus,
    Class, Subject, Faculty, Student, TimetableEntry,
    ScheduledLecture, LectureStatus, AttendanceSession, SessionStatus,
    AttendanceRecord, AttendanceStatus, AttendanceSource,
    Device, DeviceStatus, SessionPresenceWindow,
)
from app.services.bulk_import_service import execute_bulk_import_job  # noqa: E402
from app.services.report_service import generate_excel_attendance_sheet  # noqa: E402
from app.services.rate_limiter import attendance_rate_limiter  # noqa: E402


def percentile(values, p):
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, int(round((p / 100.0) * (len(s) - 1))))
    return round(s[idx], 2)


def seed_scale_tier(target_students: int, target_marks: int):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    now = datetime.datetime.utcnow()
    pw_hash = hash_password("Bench@12345")

    inst = Institution(
        name=f"Benchmark University {target_students}",
        slug=f"bench-uni-{target_students}",
        official_email=f"admin@bench{target_students}.edu",
        email_domain=f"bench{target_students}.edu",
        institution_type="UNIVERSITY",
        status=InstitutionStatus.ACTIVE.value,
    )
    db.add(inst)
    db.flush()

    db.add(InstitutionSettings(
        institution_id=inst.id,
        academic_year="2026-27",
        qr_rotation_seconds=15,
        min_attendance_threshold=75,
    ))

    admin_user = User(email="admin@bench.edu", full_name="Bench Admin", password_hash=pw_hash, role="ADMIN")
    fac_user = User(email="faculty@bench.edu", full_name="Bench Faculty", password_hash=pw_hash, role="FACULTY")
    db.add_all([admin_user, fac_user])
    db.flush()

    db.add_all([
        InstitutionMembership(institution_id=inst.id, user_id=admin_user.id, role=MembershipRole.INSTITUTION_ADMIN.value, status=MembershipStatus.ACTIVE.value),
        InstitutionMembership(institution_id=inst.id, user_id=fac_user.id, role=MembershipRole.FACULTY.value, status=MembershipStatus.ACTIVE.value),
    ])

    cls = Class(
        institution_id=inst.id,
        name="CSE Benchmark Cohort",
        code=f"CSE-{target_students}",
        semester="III",
        room_no="101",
        academic_year="2026-27",
        term_start=datetime.date(2026, 8, 1),
        term_end=datetime.date(2027, 5, 31),
    )
    sub = Subject(institution_id=inst.id, code="CS301", name="Distributed Systems", credits=4, subject_type="THEORY")
    fac = Faculty(institution_id=inst.id, user_id=fac_user.id, employee_code="FAC-01", department="CSE", abbreviation="BF")
    db.add_all([cls, sub, fac])
    db.flush()

    tt = TimetableEntry(
        institution_id=inst.id,
        class_id=cls.id,
        subject_id=sub.id,
        faculty_id=fac.id,
        day_of_week=0,
        start_time=datetime.time(9, 0),
        end_time=datetime.time(10, 0),
        room="101",
        effective_from=datetime.date(2026, 8, 1),
        effective_until=datetime.date(2027, 5, 31),
    )
    db.add(tt)
    db.flush()

    # Bulk insert students + users + devices
    stu_users = [
        User(email=f"stu{i}@bench.edu", full_name=f"Student {i}", password_hash=pw_hash, role="STUDENT")
        for i in range(target_students)
    ]
    db.bulk_save_objects(stu_users, return_defaults=True)
    db.flush()

    memberships = [
        InstitutionMembership(institution_id=inst.id, user_id=u.id, role=MembershipRole.STUDENT.value, status=MembershipStatus.ACTIVE.value)
        for u in stu_users
    ]
    students = [
        Student(
            institution_id=inst.id,
            user_id=u.id,
            enrollment_no=f"BENCH{i:06d}",
            roll_no=f"{i+1:04d}",
            class_id=cls.id,
            semester="III",
            branch="CSE",
        )
        for i, u in enumerate(stu_users)
    ]
    db.bulk_save_objects(memberships)
    db.bulk_save_objects(students, return_defaults=True)
    db.flush()

    raw_secrets = {}
    devices = []
    for i, st in enumerate(students[:min(100, len(students))]):
        raw_sec = generate_device_secret()
        tok = f"bench_dev_{st.id}"
        raw_secrets[st.id] = (st.user_id, tok, raw_sec)
        devices.append(Device(
            institution_id=inst.id,
            student_id=st.id,
            device_token=tok,
            device_secret_hash=hash_device_secret(raw_sec),
            status=DeviceStatus.ACTIVE.value,
        ))
    db.bulk_save_objects(devices, return_defaults=True)
    db.flush()

    # Create past conducted sessions + live active session to hold target_marks attendance rows
    sessions_needed = max(1, (target_marks + target_students - 1) // target_students)
    all_records = []
    remaining = target_marks
    for s_idx in range(sessions_needed):
        lec = ScheduledLecture(
            institution_id=inst.id,
            timetable_id=tt.id,
            date=datetime.date(2026, 9, 1) + datetime.timedelta(days=s_idx),
            scheduled_start=datetime.time(9, 0),
            scheduled_end=datetime.time(10, 0),
            lecture_number=s_idx + 1,
            status=LectureStatus.COMPLETED.value,
        )
        db.add(lec)
        db.flush()
        sess = AttendanceSession(
            institution_id=inst.id,
            scheduled_lecture_id=lec.id,
            token=f"bench_hist_{s_idx}",
            status=SessionStatus.CLOSED.value,
            opened_at=now - datetime.timedelta(days=sessions_needed - s_idx),
            duration_minutes=60,
        )
        db.add(sess)
        db.flush()

        batch = min(remaining, len(students))
        for st in students[:batch]:
            all_records.append(AttendanceRecord(
                institution_id=inst.id,
                session_id=sess.id,
                student_id=st.id,
                timestamp=now,
                status=AttendanceStatus.PRESENT.value,
                source=AttendanceSource.QR_SCAN.value,
            ))
        remaining -= batch

    db.bulk_save_objects(all_records)

    # Live ACTIVE lecture + session for live QR & mark tests
    live_lec = ScheduledLecture(
        institution_id=inst.id,
        timetable_id=tt.id,
        date=datetime.date.today(),
        scheduled_start=datetime.time(9, 0),
        scheduled_end=datetime.time(10, 0),
        lecture_number=sessions_needed + 1,
        status=LectureStatus.ACTIVE.value,
    )
    db.add(live_lec)
    db.flush()
    live_sess = AttendanceSession(
        institution_id=inst.id,
        scheduled_lecture_id=live_lec.id,
        token="bench_live_session_tok",
        status=SessionStatus.ACTIVE.value,
        opened_at=now,
        duration_minutes=60,
        presence_challenge_required=True,
    )
    db.add(live_sess)
    db.commit()

    res = {
        "institution_id": inst.id,
        "admin_user_id": admin_user.id,
        "faculty_user_id": fac_user.id,
        "first_student_user_id": stu_users[0].id,
        "live_session_id": live_sess.id,
        "class_id": cls.id,
        "subject_id": sub.id,
        "device_creds": raw_secrets,
    }
    db.close()
    return res


def run_tier(target_students: int, target_marks: int):
    t0 = time.perf_counter()
    info = seed_scale_tier(target_students, target_marks)
    seed_s = round(time.perf_counter() - t0, 2)

    client = TestClient(app)
    inst_id = info["institution_id"]
    admin_hdr = {"Authorization": f"Bearer {create_access_token({'sub': str(info['admin_user_id']), 'institution_id': inst_id, 'role': 'INSTITUTION_ADMIN', 'scope': 'access'})}"}
    fac_hdr = {"Authorization": f"Bearer {create_access_token({'sub': str(info['faculty_user_id']), 'institution_id': inst_id, 'role': 'FACULTY', 'scope': 'access'})}"}
    stu_hdr = {"Authorization": f"Bearer {create_access_token({'sub': str(info['first_student_user_id']), 'institution_id': inst_id, 'role': 'STUDENT', 'scope': 'access'})}"}

    # 1. Student dashboard latency (15 iterations)
    stu_lat = []
    for _ in range(15):
        s = time.perf_counter()
        r = client.get("/api/v1/dashboard/student", headers=stu_hdr)
        assert r.status_code == 200
        stu_lat.append((time.perf_counter() - s) * 1000)

    # 2. Admin dashboard latency (10 iterations)
    adm_lat = []
    for _ in range(10):
        s = time.perf_counter()
        r = client.get("/api/v1/dashboard/admin", headers=admin_hdr)
        assert r.status_code == 200
        adm_lat.append((time.perf_counter() - s) * 1000)

    # 3. 15s Rotating QR + synchronized presence fetch (20 iterations)
    qr_lat = []
    live_qr_payload = None
    for _ in range(20):
        s = time.perf_counter()
        r = client.get(f"/api/v1/attendance/session/{info['live_session_id']}/rotating-token", headers=fac_hdr)
        assert r.status_code == 200
        live_qr_payload = r.json()
        qr_lat.append((time.perf_counter() - s) * 1000)

    # Ensure enough time left in 15s window for concurrent mark burst
    if live_qr_payload["seconds_remaining"] < 4.5:
        time.sleep(5.0)
        live_qr_payload = client.get(f"/api/v1/attendance/session/{info['live_session_id']}/rotating-token", headers=fac_hdr).json()

    # 4. Concurrent 50-student scan burst
    attendance_rate_limiter.reset()
    creds_list = list(info["device_creds"].values())[:50]

    def mark_one(cred):
        u_id, dev_tok, dev_sec = cred
        hdr = {"Authorization": f"Bearer {create_access_token({'sub': str(u_id), 'institution_id': inst_id, 'role': 'STUDENT', 'scope': 'access'})}"}
        st_t = time.perf_counter()
        resp = client.post(
            "/api/v1/attendance/mark",
            json={
                "session_token": live_qr_payload["rotating_token"],
                "device_token": dev_tok,
                "device_secret": dev_sec,
                "presence_code": live_qr_payload["presence_code"],
            },
            headers=hdr,
        )
        return resp.status_code, (time.perf_counter() - st_t) * 1000

    burst_t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(mark_one, creds_list))
    burst_total_ms = round((time.perf_counter() - burst_t0) * 1000, 2)
    mark_lats = [lat for _, lat in results]
    ok_count = sum(1 for code, _ in results if code == 200)

    # 5. Excel export time
    db = SessionLocal()
    ex_t0 = time.perf_counter()
    xls = generate_excel_attendance_sheet(db, inst_id, info["class_id"], info["subject_id"])
    excel_ms = round((time.perf_counter() - ex_t0) * 1000, 2)
    db.close()

    # 6. Bulk CSV onboarding (250 new rows)
    from app.models.schema import BulkImportJob, BulkImportStatus
    csv_lines = ["email,full_name,enrollment_no,roll_no,class_code,semester,branch"]
    for i in range(250):
        csv_lines.append(f"bulk{target_students}_{i}@bench.edu,Bulk Student {i},BLK{target_students}{i:04d},B{i:04d},CSE-{target_students},III,CSE")
    csv_bytes = "\n".join(csv_lines).encode("utf-8")
    db = SessionLocal()
    import hashlib
    job = BulkImportJob(
        institution_id=inst_id,
        uploaded_by_user_id=info["admin_user_id"],
        import_type="STUDENT",
        filename="bench.csv",
        file_hash=hashlib.sha256(csv_bytes).hexdigest(),
        status=BulkImportStatus.PENDING.value,
        total_rows=250,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    blk_t0 = time.perf_counter()
    completed_job = execute_bulk_import_job(db, job.id, inst_id, info["admin_user_id"], "STUDENT", csv_bytes, "bench.csv")
    bulk_ms = round((time.perf_counter() - blk_t0) * 1000, 2)
    bulk_created = completed_job.success_count
    db.close()

    return {
        "students": target_students,
        "historical_records": target_marks,
        "seed_seconds": seed_s,
        "student_dashboard_ms": {"mean": round(statistics.mean(stu_lat), 2), "p95": percentile(stu_lat, 95)},
        "admin_dashboard_ms": {"mean": round(statistics.mean(adm_lat), 2), "p95": percentile(adm_lat, 95)},
        "rotating_qr_15s_ms": {"mean": round(statistics.mean(qr_lat), 2), "p95": percentile(qr_lat, 95)},
        "burst_50_scans": {"ok": ok_count, "total_ms": burst_total_ms, "per_req_p95_ms": percentile(mark_lats, 95)},
        "excel_export_ms": excel_ms,
        "excel_bytes": len(xls),
        "bulk_250_csv_ms": bulk_ms,
        "bulk_created": bulk_created,
    }


if __name__ == "__main__":
    import json
    tiers = [(500, 500), (1500, 5000), (3000, 20000)]
    report = [run_tier(s, m) for s, m in tiers]
    print(json.dumps(report, indent=2))
