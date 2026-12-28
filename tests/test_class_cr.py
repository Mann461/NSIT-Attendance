import datetime
import secrets
from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal, set_tenant_context, clear_tenant_context
from app.models.schema import (
    Institution, InstitutionStatus, InstitutionMembership, MembershipRole, MembershipStatus,
    User, Class, Student, Faculty, Subject, TimetableEntry, ScheduledLecture, LectureStatus,
)
from app.auth.security import hash_password
from app.services.rate_limiter import auth_rate_limiter

client = TestClient(app)


def test_class_cr_full_class_rights_and_cross_class_isolation():
    auth_rate_limiter.reset()
    sfx = secrets.token_hex(4)

    db = SessionLocal()
    try:
        set_tenant_context(db, None, is_platform_admin=True, local=False)
        inst = Institution(
            name=f"CR Test Inst {sfx}",
            slug=f"cr-inst-{sfx}",
            official_email=f"admin@{sfx}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        db.add(inst)
        db.flush()

        admin_u = User(
            email=f"admin-{sfx}@{sfx}.edu",
            password_hash=hash_password("AdminPass@123"),
            full_name="Inst Admin",
            role="INSTITUTION_ADMIN",
            email_verified=True,
            is_active=True,
        )
        fac_u = User(
            email=f"fac-{sfx}@{sfx}.edu",
            password_hash=hash_password("FacPass@123"),
            full_name="Prof One",
            role="FACULTY",
            email_verified=True,
            is_active=True,
        )
        stu_a_u = User(
            email=f"stua-{sfx}@{sfx}.edu",
            password_hash=hash_password("StuPass@123"),
            full_name="Student Alpha",
            role="STUDENT",
            email_verified=True,
            is_active=True,
        )
        stu_b_u = User(
            email=f"stub-{sfx}@{sfx}.edu",
            password_hash=hash_password("StuPass@123"),
            full_name="Student Beta",
            role="STUDENT",
            email_verified=True,
            is_active=True,
        )
        db.add_all([admin_u, fac_u, stu_a_u, stu_b_u])
        db.flush()

        for u, role in [
            (admin_u, MembershipRole.INSTITUTION_ADMIN.value),
            (fac_u, MembershipRole.FACULTY.value),
            (stu_a_u, MembershipRole.STUDENT.value),
            (stu_b_u, MembershipRole.STUDENT.value),
        ]:
            db.add(InstitutionMembership(
                user_id=u.id,
                institution_id=inst.id,
                role=role,
                status=MembershipStatus.ACTIVE.value,
                is_default=True,
            ))

        today = datetime.date.today()
        cls_a = Class(
            institution_id=inst.id,
            name="Sem 1 Class",
            code=f"SEM1-{sfx}",
            semester="I",
            room_no="101",
            academic_year="2026-27",
            term_start=today - datetime.timedelta(days=30),
            term_end=today + datetime.timedelta(days=180),
        )
        cls_b = Class(
            institution_id=inst.id,
            name="Sem 3 Class",
            code=f"SEM3-{sfx}",
            semester="III",
            room_no="109",
            academic_year="2026-27",
            term_start=today - datetime.timedelta(days=30),
            term_end=today + datetime.timedelta(days=180),
        )
        db.add_all([cls_a, cls_b])
        db.flush()

        fac = Faculty(
            institution_id=inst.id,
            user_id=fac_u.id,
            employee_code=f"FAC-{sfx}",
            department="CSE",
        )
        stu_a = Student(
            institution_id=inst.id,
            user_id=stu_a_u.id,
            enrollment_no=f"ENRA-{sfx}",
            roll_no="001",
            class_id=cls_a.id,
            semester="I",
            branch="CSE",
        )
        stu_b = Student(
            institution_id=inst.id,
            user_id=stu_b_u.id,
            enrollment_no=f"ENRB-{sfx}",
            roll_no="001",
            class_id=cls_b.id,
            semester="III",
            branch="CSE",
        )
        sub = Subject(
            institution_id=inst.id,
            code=f"EM1-{sfx}",
            name="Engineering Math 1",
            credits=4,
            subject_type="THEORY",
        )
        db.add_all([fac, stu_a, stu_b, sub])
        db.flush()

        tt_a = TimetableEntry(
            institution_id=inst.id,
            class_id=cls_a.id,
            subject_id=sub.id,
            faculty_id=fac.id,
            day_of_week=today.weekday(),
            start_time=datetime.time(9, 30),
            end_time=datetime.time(10, 25),
            room="101",
            effective_from=today - datetime.timedelta(days=10),
            effective_until=today + datetime.timedelta(days=60),
        )
        tt_b = TimetableEntry(
            institution_id=inst.id,
            class_id=cls_b.id,
            subject_id=sub.id,
            faculty_id=fac.id,
            day_of_week=today.weekday(),
            start_time=datetime.time(11, 0),
            end_time=datetime.time(11, 55),
            room="109",
            effective_from=today - datetime.timedelta(days=10),
            effective_until=today + datetime.timedelta(days=60),
        )
        db.add_all([tt_a, tt_b])
        db.flush()

        lec_a = ScheduledLecture(
            institution_id=inst.id,
            timetable_id=tt_a.id,
            date=today,
            scheduled_start=datetime.time(9, 30),
            scheduled_end=datetime.time(10, 25),
            status=LectureStatus.SCHEDULED.value,
        )
        lec_b = ScheduledLecture(
            institution_id=inst.id,
            timetable_id=tt_b.id,
            date=today,
            scheduled_start=datetime.time(11, 0),
            scheduled_end=datetime.time(11, 55),
            status=LectureStatus.SCHEDULED.value,
        )
        db.add_all([lec_a, lec_b])
        db.commit()

        admin_email = admin_u.email
        cls_a_id, cls_b_id = cls_a.id, cls_b.id
        lec_a_id, lec_b_id = lec_a.id, lec_b.id
        stu_a_id, stu_b_id = stu_a.id, stu_b.id
    finally:
        clear_tenant_context(db)
        db.close()

    # 1. Admin assigns CR to Class A
    adm_login = client.post("/api/v1/auth/login", json={"email_or_enrollment": admin_email, "password": "AdminPass@123"})
    assert adm_login.status_code == 200
    adm_hdr = {"Authorization": f"Bearer {adm_login.json()['access_token']}"}

    cr_email = f"cr.sem1.{sfx}@{sfx}.edu"
    r_assign = client.post(
        f"/api/v1/institutions/current/classes/{cls_a_id}/cr",
        json={"email": cr_email, "full_name": "Sem 1 CR"},
        headers=adm_hdr,
    )
    assert r_assign.status_code == 200, r_assign.text
    cr_temp_pwd = r_assign.json()["temporary_password"]
    assert cr_temp_pwd

    # 2. CR logs in and sets permanent password
    cr_login = client.post("/api/v1/auth/login", json={"email_or_enrollment": cr_email, "password": cr_temp_pwd})
    assert cr_login.status_code == 200
    assert cr_login.json()["active_role"] == "CLASS_CR"
    assert cr_login.json()["user"]["cr_class_id"] == cls_a_id
    cr_hdr = {"Authorization": f"Bearer {cr_login.json()['access_token']}"}

    r_chg = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": cr_temp_pwd, "new_password": "CrNewPass@123"},
        headers=cr_hdr,
    )
    assert r_chg.status_code == 200
    cr_hdr = {"Authorization": f"Bearer {r_chg.json()['access_token']}"}

    # 3. CR sees ONLY Class A schedule, confirms lecture A, starts QR, edits attendance
    r_sched = client.get("/api/v1/timetable/schedule", headers=cr_hdr)
    assert r_sched.status_code == 200
    lecs = r_sched.json()["lectures"]
    assert len(lecs) == 1
    assert lecs[0]["id"] == lec_a_id

    assert client.post(f"/api/v1/attendance/lecture/{lec_a_id}/confirm", json={"status": "CONFIRMED"}, headers=cr_hdr).status_code == 200
    r_start = client.post(f"/api/v1/attendance/lecture/{lec_a_id}/start", json={"duration_minutes": 5}, headers=cr_hdr)
    assert r_start.status_code == 200
    sess_id = r_start.json()["session_id"]

    r_edit = client.post(
        f"/api/v1/attendance/session/{sess_id}/edit",
        json={"student_id": stu_a_id, "status": "PRESENT"},
        headers=cr_hdr,
    )
    assert r_edit.status_code == 200

    # 4. CR sees only Class A students and Class A dashboard, and is blocked from Class B & Admin settings
    r_stus = client.get("/api/v1/institutions/current/students", headers=cr_hdr)
    assert r_stus.status_code == 200
    assert r_stus.json()["total"] == 1
    assert r_stus.json()["items"][0]["id"] == stu_a_id

    assert client.get(f"/api/v1/institutions/current/students?class_id={cls_b_id}", headers=cr_hdr).status_code == 403
    assert client.post(f"/api/v1/attendance/lecture/{lec_b_id}/confirm", json={"status": "CONFIRMED"}, headers=cr_hdr).status_code == 403
    assert client.delete(f"/api/v1/institutions/current/students/{stu_b_id}", headers=cr_hdr).status_code == 403
    assert client.get(f"/api/v1/dashboard/admin?class_id={cls_b_id}", headers=cr_hdr).status_code == 403
    assert client.get("/api/v1/reports/audit-logs", headers=cr_hdr).status_code == 403

    # 5. Admin can remove CR cleanly
    r_rem = client.delete(f"/api/v1/institutions/current/classes/{cls_a_id}/cr", headers=adm_hdr)
    assert r_rem.status_code == 200
