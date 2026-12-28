import datetime
import secrets
from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal, set_tenant_context, clear_tenant_context
from app.models.schema import (
    Institution, InstitutionStatus, InstitutionMembership, MembershipRole, MembershipStatus,
    User, Class, Student, Faculty, Subject, TimetableEntry, ScheduledLecture,
    AttendanceSession, AttendanceRecord, Device, DeviceStatus,
)
from app.auth.security import hash_password
from app.services.rate_limiter import auth_rate_limiter

client = TestClient(app)


def _setup_inst_and_admin():
    auth_rate_limiter.reset()
    sfx = secrets.token_hex(4)
    db = SessionLocal()
    try:
        set_tenant_context(db, None, is_platform_admin=True, local=False)
        inst = Institution(
            name=f"Rollover Inst {sfx}",
            slug=f"rollover-{sfx}",
            official_email=f"admin@{sfx}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        db.add(inst)
        db.flush()

        adm_u = User(
            email=f"admin-{sfx}@{sfx}.edu",
            password_hash=hash_password("AdminPass@123"),
            full_name="Inst Admin",
            role="INSTITUTION_ADMIN",
            email_verified=True,
            is_active=True,
        )
        db.add(adm_u)
        db.flush()
        db.add(InstitutionMembership(
            user_id=adm_u.id,
            institution_id=inst.id,
            role=MembershipRole.INSTITUTION_ADMIN.value,
            status=MembershipStatus.ACTIVE.value,
            is_default=True,
        ))
        db.commit()
        adm_email = adm_u.email
        inst_id = inst.id
    finally:
        clear_tenant_context(db)
        db.close()

    r = client.post("/api/v1/auth/login", json={"email_or_enrollment": adm_email, "password": "AdminPass@123"})
    assert r.status_code == 200
    return inst_id, sfx, {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_bulk_upsert_students_faculty_timetable_and_conflict_guard():
    inst_id, sfx, adm_hdr = _setup_inst_and_admin()

    # 1. Initial student upload
    csv1 = (
        "email,full_name,enrollment_no,roll_no,class_code,semester,branch\n"
        f"s1.{sfx}@nsit.ac.in,Student One,ENR1-{sfx},001,SEM3-{sfx},III,CSE\n"
        f"s2.{sfx}@nsit.ac.in,Student Two,ENR2-{sfx},002,SEM3-{sfx},III,CSE\n"
    ).encode("utf-8")

    r_c1 = client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("stu1.csv", csv1, "text/csv")},
        data={"import_type": "STUDENT", "onboarding_mode": "direct", "on_existing": "create_only"},
        headers=adm_hdr,
    )
    assert r_c1.status_code == 200, r_c1.text
    assert r_c1.json()["success_count"] == 2

    # Record s1 password_hash & bind a trusted device to s1
    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        s1 = db.query(Student).filter(Student.enrollment_no == f"ENR1-{sfx}").first()
        orig_pwd_hash = s1.user.password_hash
        s1_id = s1.id
        db.add(Device(
            institution_id=inst_id,
            student_id=s1_id,
            device_token=f"dev-{sfx}",
            status=DeviceStatus.ACTIVE.value,
        ))
        db.commit()
    finally:
        clear_tenant_context(db)
        db.close()

    # 2. Re-upload in upsert mode: s1 promoted to SEM4, s3 created new, no temp pwd for s1
    csv2 = (
        "email,full_name,enrollment_no,roll_no,class_code,semester,branch\n"
        f"s1.{sfx}@nsit.ac.in,Student One Promoted,ENR1-{sfx},001,SEM4-{sfx},IV,CSE\n"
        f"s3.{sfx}@nsit.ac.in,Student Three,ENR3-{sfx},003,SEM4-{sfx},IV,CSE\n"
    ).encode("utf-8")

    r_prev = client.post(
        "/api/v1/onboarding/bulk/preview",
        files={"file": ("stu2.csv", csv2, "text/csv")},
        data={"import_type": "STUDENT", "on_existing": "upsert"},
        headers=adm_hdr,
    )
    assert r_prev.status_code == 200
    prev = r_prev.json()
    assert prev["new_count"] == 1
    assert prev["update_count"] == 1
    assert prev["error_count"] == 0

    r_c2 = client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("stu2.csv", csv2, "text/csv")},
        data={"import_type": "STUDENT", "onboarding_mode": "direct", "on_existing": "upsert"},
        headers=adm_hdr,
    )
    assert r_c2.status_code == 200, r_c2.text
    c2 = r_c2.json()
    assert c2["created_count"] == 1
    assert c2["updated_count"] == 1
    assert len(c2["generated_credentials"]) == 1  # only s3 got a new temp password

    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        s1_after = db.query(Student).filter(Student.id == s1_id).first()
        assert s1_after.semester == "IV"
        assert s1_after.user.full_name == "Student One Promoted"
        assert s1_after.user.password_hash == orig_pwd_hash
        assert db.query(Device).filter(Device.student_id == s1_id, Device.status == DeviceStatus.ACTIVE.value).count() == 1
    finally:
        clear_tenant_context(db)
        db.close()

    # 3. Conflict check: s1 email paired with s2 enrollment -> rejected in preview
    csv_conflict = (
        "email,full_name,enrollment_no,roll_no,class_code,semester,branch\n"
        f"s1.{sfx}@nsit.ac.in,Mismatch,ENR2-{sfx},001,SEM4-{sfx},IV,CSE\n"
    ).encode("utf-8")
    r_conf = client.post(
        "/api/v1/onboarding/bulk/preview",
        files={"file": ("bad.csv", csv_conflict, "text/csv")},
        data={"import_type": "STUDENT", "on_existing": "upsert"},
        headers=adm_hdr,
    )
    assert r_conf.status_code == 200
    assert r_conf.json()["error_count"] == 1

    # 4. Faculty bulk upsert
    fac_csv1 = (
        "email,full_name,employee_code,department,abbreviation\n"
        f"f1.{sfx}@nsit.ac.in,Prof Old,FAC1-{sfx},CS,PO\n"
    ).encode("utf-8")
    assert client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("f1.csv", fac_csv1, "text/csv")},
        data={"import_type": "FACULTY", "onboarding_mode": "direct", "on_existing": "upsert"},
        headers=adm_hdr,
    ).status_code == 200

    fac_csv2 = (
        "email,full_name,employee_code,department,abbreviation\n"
        f"f1.{sfx}@nsit.ac.in,Prof Updated,FAC1-{sfx},Cyber Security,PU\n"
    ).encode("utf-8")
    r_f2 = client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("f2.csv", fac_csv2, "text/csv")},
        data={"import_type": "FACULTY", "onboarding_mode": "direct", "on_existing": "upsert"},
        headers=adm_hdr,
    )
    assert r_f2.status_code == 200
    assert r_f2.json()["updated_count"] == 1

    # 5. Timetable upsert + close previous slots
    tt_csv1 = (
        "day_of_week,start_time,end_time,subject_code,subject_name,credits,subject_type,faculty_employee_code,class_code,room,effective_from\n"
        f"0,09:30,10:25,SUB1-{sfx},Old Name,3,THEORY,FAC1-{sfx},SEM4-{sfx},101,2026-07-01\n"
    ).encode("utf-8")
    assert client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("tt1.csv", tt_csv1, "text/csv")},
        data={"import_type": "TIMETABLE", "on_existing": "upsert"},
        headers=adm_hdr,
    ).status_code == 200

    tt_csv2 = (
        "day_of_week,start_time,end_time,subject_code,subject_name,credits,subject_type,faculty_employee_code,class_code,room,effective_from\n"
        f"1,10:30,11:25,SUB1-{sfx},New Subject Name,4,THEORY,FAC1-{sfx},SEM4-{sfx},109,2027-01-05\n"
    ).encode("utf-8")
    r_tt2 = client.post(
        "/api/v1/onboarding/bulk/commit",
        files={"file": ("tt2.csv", tt_csv2, "text/csv")},
        data={"import_type": "TIMETABLE", "on_existing": "upsert", "replace_existing_timetable": "true"},
        headers=adm_hdr,
    )
    assert r_tt2.status_code == 200, r_tt2.text
    assert r_tt2.json()["success_count"] == 1

    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        sub = db.query(Subject).filter(Subject.code == f"SUB1-{sfx}").first()
        assert sub.name == "New Subject Name"
        old_slot = db.query(TimetableEntry).filter(TimetableEntry.day_of_week == 0, TimetableEntry.subject_id == sub.id).first()
        assert old_slot.effective_until == datetime.date(2027, 1, 4)
    finally:
        clear_tenant_context(db)
        db.close()


def test_promote_class_preserves_attendance_ends_timetable_and_handles_cr():
    inst_id, sfx, adm_hdr = _setup_inst_and_admin()

    # Create source class, student, faculty, subject, timetable, and past attendance record
    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        src = Class(
            institution_id=inst_id,
            name="B.Tech CSE",
            code=f"CSE3-{sfx}",
            semester="III",
            room_no="109",
            academic_year="2026-27",
            term_start=datetime.date(2026, 7, 1),
            term_end=datetime.date(2026, 12, 31),
        )
        fac_u = User(
            email=f"facp.{sfx}@nsit.ac.in",
            password_hash=hash_password("FacPass@123"),
            full_name="Fac P",
            role="FACULTY",
            email_verified=True,
            is_active=True,
        )
        stu_u = User(
            email=f"stup.{sfx}@nsit.ac.in",
            password_hash=hash_password("StuPass@123"),
            full_name="Stu P",
            role="STUDENT",
            email_verified=True,
            is_active=True,
        )
        db.add_all([src, fac_u, stu_u])
        db.flush()
        db.add(InstitutionMembership(user_id=fac_u.id, institution_id=inst_id, role="FACULTY", status="ACTIVE", is_default=True))
        db.add(InstitutionMembership(user_id=stu_u.id, institution_id=inst_id, role="STUDENT", status="ACTIVE", is_default=True))
        fac = Faculty(institution_id=inst_id, user_id=fac_u.id, employee_code=f"FP-{sfx}", department="CSE")
        stu = Student(institution_id=inst_id, user_id=stu_u.id, enrollment_no=f"EP-{sfx}", roll_no="001", class_id=src.id, semester="III", branch="CSE")
        sub = Subject(institution_id=inst_id, code=f"SP-{sfx}", name="Algorithms", credits=3, subject_type="THEORY")
        db.add_all([fac, stu, sub])
        db.flush()
        tt = TimetableEntry(
            institution_id=inst_id, class_id=src.id, subject_id=sub.id, faculty_id=fac.id,
            day_of_week=0, start_time=datetime.time(9, 30), end_time=datetime.time(10, 25), room="109",
            effective_from=datetime.date(2026, 7, 1), effective_until=datetime.date(2026, 12, 31),
        )
        db.add(tt)
        db.flush()
        lec = ScheduledLecture(
            institution_id=inst_id, timetable_id=tt.id, date=datetime.date(2026, 9, 14),
            scheduled_start=datetime.time(9, 30), scheduled_end=datetime.time(10, 25), status="COMPLETED",
        )
        db.add(lec)
        db.flush()
        sess = AttendanceSession(institution_id=inst_id, scheduled_lecture_id=lec.id, token=f"tok-{sfx}", status="CLOSED")
        db.add(sess)
        db.flush()
        db.add(AttendanceRecord(institution_id=inst_id, session_id=sess.id, student_id=stu.id, status="PRESENT", source="QR_SCAN"))
        db.commit()
        src_id, stu_id, sess_id = src.id, stu.id, sess.id
    finally:
        clear_tenant_context(db)
        db.close()

    # Assign CR to source class
    cr_email = f"crp.{sfx}@nsit.ac.in"
    assert client.post(
        f"/api/v1/institutions/current/classes/{src_id}/cr",
        json={"email": cr_email, "full_name": "CR P"},
        headers=adm_hdr,
    ).status_code == 200

    # Promote source class -> CSE4 with timetable_action=copy & cr_action=transfer
    r_prom = client.post(
        f"/api/v1/institutions/current/classes/{src_id}/promote",
        json={
            "new_name": "B.Tech CSE",
            "new_code": f"CSE4-{sfx}",
            "new_semester": "IV",
            "new_room_no": "110",
            "new_term_start": "2027-01-05",
            "new_term_end": "2027-05-31",
            "timetable_action": "copy",
            "cr_action": "transfer",
        },
        headers=adm_hdr,
    )
    assert r_prom.status_code == 200, r_prom.text
    prom = r_prom.json()
    assert prom["promoted_students"] == 1
    assert prom["copied_timetable_slots"] == 1
    assert prom["cr_status"] == "transferred"

    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        stu_after = db.query(Student).filter(Student.id == stu_id).first()
        assert stu_after.class_id == prom["target_class_id"]
        assert stu_after.semester == "IV"
        # Past attendance record remains intact under old session
        assert db.query(AttendanceRecord).filter(AttendanceRecord.session_id == sess_id, AttendanceRecord.student_id == stu_id).count() == 1
        # CR transferred to target class
        cr_m = db.query(InstitutionMembership).join(User, InstitutionMembership.user_id == User.id).filter(User.email == cr_email).first()
        assert cr_m.role == "CLASS_CR"
        assert cr_m.cr_class_id == prom["target_class_id"]
        # Source timetable was already <= 2027-01-04 so it was not extended forward
        old_tt = db.query(TimetableEntry).filter(TimetableEntry.class_id == src_id).first()
        assert old_tt.effective_until <= datetime.date(2027, 1, 4)
    finally:
        clear_tenant_context(db)
        db.close()


def test_force_delete_in_use_class_cleans_dependencies_without_affecting_other_classes():
    inst_id, sfx, adm_hdr = _setup_inst_and_admin()

    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        c_del = Class(
            institution_id=inst_id, name="To Delete", code=f"DEL-{sfx}", semester="I", room_no="101",
            academic_year="2026-27", term_start=datetime.date(2026, 7, 1), term_end=datetime.date(2026, 12, 31),
        )
        c_keep = Class(
            institution_id=inst_id, name="To Keep", code=f"KEEP-{sfx}", semester="II", room_no="102",
            academic_year="2026-27", term_start=datetime.date(2026, 7, 1), term_end=datetime.date(2026, 12, 31),
        )
        fac_u = User(email=f"fd.{sfx}@nsit.ac.in", password_hash=hash_password("Fac@1234"), full_name="Fac D", role="FACULTY", email_verified=True, is_active=True)
        stu_u = User(email=f"sd.{sfx}@nsit.ac.in", password_hash=hash_password("Stu@1234"), full_name="Stu D", role="STUDENT", email_verified=True, is_active=True)
        db.add_all([c_del, c_keep, fac_u, stu_u])
        db.flush()
        db.add(InstitutionMembership(user_id=fac_u.id, institution_id=inst_id, role="FACULTY", status="ACTIVE", is_default=True))
        db.add(InstitutionMembership(user_id=stu_u.id, institution_id=inst_id, role="STUDENT", status="ACTIVE", is_default=True))
        fac = Faculty(institution_id=inst_id, user_id=fac_u.id, employee_code=f"FD-{sfx}", department="CSE")
        stu = Student(institution_id=inst_id, user_id=stu_u.id, enrollment_no=f"ED-{sfx}", roll_no="001", class_id=c_del.id, semester="I", branch="CSE")
        sub = Subject(institution_id=inst_id, code=f"SD-{sfx}", name="Math", credits=3, subject_type="THEORY")
        db.add_all([fac, stu, sub])
        db.flush()
        db.add(Device(institution_id=inst_id, student_id=stu.id, device_token=f"devd-{sfx}", status=DeviceStatus.ACTIVE.value))
        tt = TimetableEntry(
            institution_id=inst_id, class_id=c_del.id, subject_id=sub.id, faculty_id=fac.id,
            day_of_week=0, start_time=datetime.time(9, 30), end_time=datetime.time(10, 25), room="101",
            effective_from=datetime.date(2026, 7, 1), effective_until=datetime.date(2026, 12, 31),
        )
        db.add(tt)
        db.flush()
        lec = ScheduledLecture(
            institution_id=inst_id, timetable_id=tt.id, date=datetime.date(2026, 9, 14),
            scheduled_start=datetime.time(9, 30), scheduled_end=datetime.time(10, 25), status="COMPLETED",
        )
        db.add(lec)
        db.flush()
        sess = AttendanceSession(institution_id=inst_id, scheduled_lecture_id=lec.id, token=f"tokd-{sfx}", status="CLOSED")
        db.add(sess)
        db.flush()
        db.add(AttendanceRecord(institution_id=inst_id, session_id=sess.id, student_id=stu.id, status="PRESENT", source="QR_SCAN"))
        db.commit()
        c_del_id, c_keep_id = c_del.id, c_keep.id
    finally:
        clear_tenant_context(db)
        db.close()

    # Assign CR to c_del
    assert client.post(
        f"/api/v1/institutions/current/classes/{c_del_id}/cr",
        json={"email": f"crd.{sfx}@nsit.ac.in", "full_name": "CR D"},
        headers=adm_hdr,
    ).status_code == 200

    # Default DELETE without force -> 409 Conflict
    r_409 = client.delete(f"/api/v1/institutions/current/classes/{c_del_id}", headers=adm_hdr)
    assert r_409.status_code == 409

    # Force DELETE -> 200 OK and cleans all dependencies while leaving c_keep intact
    r_200 = client.delete(f"/api/v1/institutions/current/classes/{c_del_id}?force=true", headers=adm_hdr)
    assert r_200.status_code == 200, r_200.text
    d = r_200.json()
    assert d["deleted"] is True
    assert d["deleted_students"] == 1
    assert d["deleted_timetable_slots"] == 1
    assert d["deleted_sessions"] == 1

    db = SessionLocal()
    try:
        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        assert db.query(Class).filter(Class.id == c_del_id).first() is None
        assert db.query(Class).filter(Class.id == c_keep_id).first() is not None
    finally:
        clear_tenant_context(db)
        db.close()
