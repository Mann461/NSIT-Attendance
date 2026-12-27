import io
import os
import sys
import datetime
import secrets
import openpyxl
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.main import app
from app.database import SessionLocal, utc_now
from app.models.schema import (
    User, Institution, InstitutionStatus, InstitutionInvite, InviteStatus,
    InstitutionMembership, MembershipRole,
)
from app.auth.security import hash_password, hash_token
from app.services.rate_limiter import auth_rate_limiter, invite_rate_limiter

client = TestClient(app)


def _create_platform_admin() -> dict:
    db = SessionLocal()
    try:
        email = f"platadmin_{secrets.token_hex(4)}@smartattend.io"
        u = User(
            email=email,
            password_hash=hash_password("PlatAdmin@123"),
            full_name="Platform Root",
            role="PLATFORM_ADMIN",
            is_platform_admin=True,
            email_verified=True,
        )
        db.add(u)
        db.commit()
    finally:
        db.close()

    auth_rate_limiter.reset()
    r = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": email,
        "password": "PlatAdmin@123",
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_institution_registration_approval_and_suspension_flow():
    auth_rate_limiter.reset()
    sfx = secrets.token_hex(4)
    reg_email = f"dean_{sfx}@newcollege.edu"

    # 1. Public registration -> PENDING
    r_reg = client.post("/api/v1/institutions/register", json={
        "name": f"Horizon Institute {sfx}",
        "official_email": reg_email,
        "contact_person": "Dr. Horizon",
        "phone": "+91-9876543210",
        "institution_type": "COLLEGE",
        "website": "https://horizon.edu",
        "admin_full_name": "Dr. Horizon",
        "admin_password": "HorizonPassword@123",
    })
    assert r_reg.status_code == 200, r_reg.text
    inst_id = r_reg.json()["institution_id"]
    assert r_reg.json()["status"] == "PENDING"

    # Login blocked while PENDING
    r_login_pending = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": reg_email,
        "password": "HorizonPassword@123",
    })
    assert r_login_pending.status_code == 403

    # Non-platform-admin cannot approve institutions
    r_nsit = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": "admin@nsit.ac.in",
        "password": "Admin@123",
    })
    nsit_hdr = {"Authorization": f"Bearer {r_nsit.json()['access_token']}"}
    assert client.post(
        f"/api/v1/platform/institutions/{inst_id}/status",
        json={"status": "ACTIVE"},
        headers=nsit_hdr,
    ).status_code == 403

    # 2. Platform Admin approves -> ACTIVE
    pa_hdr = _create_platform_admin()
    r_app = client.post(
        f"/api/v1/platform/institutions/{inst_id}/status",
        json={"status": "ACTIVE", "reason": "Verified college domain"},
        headers=pa_hdr,
    )
    assert r_app.status_code == 200
    assert r_app.json()["status"] == "ACTIVE"

    # Now institution admin can log in
    r_login_ok = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": reg_email,
        "password": "HorizonPassword@123",
    })
    assert r_login_ok.status_code == 200
    assert r_login_ok.json()["active_role"] == "INSTITUTION_ADMIN"

    # 3. Platform Admin suspends -> login blocked (no payment/subscription involved)
    r_susp = client.post(
        f"/api/v1/platform/institutions/{inst_id}/status",
        json={"status": "SUSPENDED", "reason": "Administrative hold"},
        headers=pa_hdr,
    )
    assert r_susp.status_code == 200
    r_login_susp = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": reg_email,
        "password": "HorizonPassword@123",
    })
    assert r_login_susp.status_code == 403

    # 4. Platform Admin can remove institutions (including previously locked default slug)
    r_del = client.delete(f"/api/v1/platform/institutions/{inst_id}", headers=pa_hdr)
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is True

    # 5. Platform Admin can delete standalone global users, but cannot delete self
    me_res = client.get("/api/v1/auth/me", headers=pa_hdr)
    assert me_res.status_code == 200
    my_id = me_res.json()["id"]
    assert client.delete(f"/api/v1/platform/users/{my_id}", headers=pa_hdr).status_code == 400

    users_res = client.get("/api/v1/platform/users?limit=200", headers=pa_hdr)
    reg_user = next(u for u in users_res.json()["items"] if u["email"] == reg_email)
    r_del_user = client.delete(f"/api/v1/platform/users/{reg_user['id']}", headers=pa_hdr)
    assert r_del_user.status_code == 200
    assert r_del_user.json()["deleted"] is True


def test_invitation_lifecycle_manual_account_and_privilege_escalation_guard():
    auth_rate_limiter.reset()
    invite_rate_limiter.reset()
    pa_hdr = _create_platform_admin()
    sfx = secrets.token_hex(4)

    # Create and approve a fresh college
    r_reg = client.post("/api/v1/institutions/register", json={
        "name": f"Apex College {sfx}",
        "official_email": f"admin@apex-{sfx}.edu",
        "contact_person": "Apex Admin",
        "phone": "9998887776",
        "admin_password": "ApexPassword@123",
    })
    inst_id = r_reg.json()["institution_id"]
    client.post(f"/api/v1/platform/institutions/{inst_id}/status", json={"status": "ACTIVE"}, headers=pa_hdr)

    r_adm = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": f"admin@apex-{sfx}.edu",
        "password": "ApexPassword@123",
    })
    adm_hdr = {"Authorization": f"Bearer {r_adm.json()['access_token']}"}

    # Create a class in Apex College
    r_cls = client.post("/api/v1/institutions/current/classes", json={
        "name": "B.Tech CSE I",
        "code": "APEX-CSE-1",
        "semester": "I",
        "room_no": "A101",
        "academic_year": "2026-27",
        "term_start": "2026-07-01",
        "term_end": "2026-12-31",
    }, headers=adm_hdr)
    assert r_cls.status_code == 200
    cls_id = r_cls.json()["id"]

    # 1. Privilege escalation guard: cannot invite PLATFORM_ADMIN
    r_bad_role = client.post("/api/v1/onboarding/invites", json={
        "email": f"evil_{sfx}@example.com",
        "role": "PLATFORM_ADMIN",
    }, headers=adm_hdr)
    assert r_bad_role.status_code == 403

    # 2. Manual student account creation -> generates secure invite
    stu_email = f"stu_{sfx}@apex.edu"
    r_man = client.post("/api/v1/onboarding/accounts/manual", json={
        "email": stu_email,
        "full_name": "Rohan Patel",
        "role": "STUDENT",
        "enrollment_no": f"APX-{sfx}-001",
        "roll_no": "001",
        "class_id": cls_id,
        "semester": "I",
        "branch": "CSE",
    }, headers=adm_hdr)
    assert r_man.status_code == 200, r_man.text
    inv_tok = r_man.json()["invite_token"]

    # Verify invite endpoint works
    r_ver = client.get(f"/api/v1/onboarding/invites/verify?token={inv_tok}")
    assert r_ver.status_code == 200
    assert r_ver.json()["role"] == "STUDENT"

    # Accept invite with user-chosen password
    r_acc = client.post("/api/v1/onboarding/invites/accept", json={
        "token": inv_tok,
        "password": "StudentChosen@2026",
    })
    assert r_acc.status_code == 200, r_acc.text

    # Reused invite rejected
    assert client.post("/api/v1/onboarding/invites/accept", json={
        "token": inv_tok,
        "password": "StudentChosen@2026",
    }).status_code == 400

    # Student logs in cleanly
    r_stu_login = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": stu_email,
        "password": "StudentChosen@2026",
    })
    assert r_stu_login.status_code == 200
    assert r_stu_login.json()["active_role"] == "STUDENT"

    # 3. Link existing global account (student at Apex -> faculty at NSIT)
    r_nsit = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": "admin@nsit.ac.in",
        "password": "Admin@123",
    })
    nsit_hdr = {"Authorization": f"Bearer {r_nsit.json()['access_token']}"}
    r_link_inv = client.post("/api/v1/onboarding/invites", json={
        "email": stu_email,
        "full_name": "Rohan Patel",
        "role": "FACULTY",
        "metadata": {"employee_code": f"VIS-{sfx}", "department": "Security"},
    }, headers=nsit_hdr)
    assert r_link_inv.status_code == 200
    link_tok = r_link_inv.json()["invite_token"]

    # Wrong password rejected when linking existing global account
    assert client.post("/api/v1/onboarding/invites/accept", json={
        "token": link_tok,
        "password": "WrongPassword!",
    }).status_code == 401

    # Correct password links existing global account cleanly
    assert client.post("/api/v1/onboarding/invites/accept", json={
        "token": link_tok,
        "password": "StudentChosen@2026",
    }).status_code == 200

    # 4. Revoked and expired invites rejected
    r_rev_inv = client.post("/api/v1/onboarding/invites", json={
        "email": f"rev_{sfx}@apex.edu",
        "role": "FACULTY",
    }, headers=adm_hdr)
    rev_id = r_rev_inv.json()["invite_id"]
    rev_tok = r_rev_inv.json()["invite_token"]
    assert client.post(f"/api/v1/onboarding/invites/{rev_id}/revoke", headers=adm_hdr).status_code == 200
    assert client.post("/api/v1/onboarding/invites/accept", json={
        "token": rev_tok,
        "password": "AnyPassword@123",
    }).status_code == 400

    # Expired invite
    db = SessionLocal()
    try:
        exp_raw = f"inv_expired_{sfx}"
        db.add(InstitutionInvite(
            institution_id=inst_id,
            email=f"exp_{sfx}@apex.edu",
            role="STUDENT",
            token_hash=hash_token(exp_raw),
            status=InviteStatus.PENDING.value,
            expires_at=utc_now() - datetime.timedelta(minutes=5),
        ))
        db.commit()
    finally:
        db.close()
    assert client.post("/api/v1/onboarding/invites/accept", json={
        "token": exp_raw,
        "password": "AnyPassword@123",
    }).status_code == 400


def test_bulk_csv_and_excel_onboarding_idempotency():
    auth_rate_limiter.reset()
    invite_rate_limiter.reset()
    pa_hdr = _create_platform_admin()
    sfx = secrets.token_hex(4)

    r_reg = client.post("/api/v1/institutions/register", json={
        "name": f"Bulk Univ {sfx}",
        "official_email": f"admin@bulkuniv-{sfx}.edu",
        "contact_person": "Bulk Admin",
        "phone": "9991112223",
        "admin_password": "BulkPassword@123",
    })
    inst_id = r_reg.json()["institution_id"]
    client.post(f"/api/v1/platform/institutions/{inst_id}/status", json={"status": "ACTIVE"}, headers=pa_hdr)

    r_adm = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": f"admin@bulkuniv-{sfx}.edu",
        "password": "BulkPassword@123",
    })
    adm_hdr = {"Authorization": f"Bearer {r_adm.json()['access_token']}"}

    client.post("/api/v1/institutions/current/classes", json={
        "name": "B.Tech IT",
        "code": "IT-101",
        "semester": "I",
        "room_no": "201",
        "academic_year": "2026-27",
        "term_start": "2026-07-01",
        "term_end": "2026-12-31",
    }, headers=adm_hdr)

    # CSV upload with 2 valid rows, 1 duplicate email, 1 invalid email
    csv_text = (
        "email,full_name,enrollment_no,roll_no,class_code,semester,branch\n"
        f"a1_{sfx}@bulkuniv.edu,Alice One,BU-{sfx}-01,001,IT-101,I,IT\n"
        f"a2_{sfx}@bulkuniv.edu,Bob Two,BU-{sfx}-02,002,IT-101,I,IT\n"
        f"a1_{sfx}@bulkuniv.edu,Alice Dup,BU-{sfx}-03,003,IT-101,I,IT\n"
        "not-an-email,Bad Email,BU-04,004,IT-101,I,IT\n"
    ).encode("utf-8")

    r_prev = client.post(
        "/api/v1/onboarding/bulk/preview",
        data={"import_type": "STUDENT"},
        files={"file": ("students.csv", csv_text, "text/csv")},
        headers=adm_hdr,
    )
    assert r_prev.status_code == 200, r_prev.text
    prev = r_prev.json()
    assert prev["total_rows"] == 4
    assert prev["valid_count"] == 2
    assert prev["error_count"] == 2

    # Commit CSV import
    r_comm = client.post(
        "/api/v1/onboarding/bulk/commit",
        data={"import_type": "STUDENT"},
        files={"file": ("students.csv", csv_text, "text/csv")},
        headers=adm_hdr,
    )
    assert r_comm.status_code == 200, r_comm.text
    comm = r_comm.json()
    assert comm["success_count"] == 2
    assert comm["skipped_count"] == 2
    assert comm["idempotent_replay"] is False
    assert len(comm["generated_invites"]) == 2
    assert all(inv.get("invite_token") for inv in comm["generated_invites"])

    # Re-uploading identical file triggers idempotent replay
    r_replay = client.post(
        "/api/v1/onboarding/bulk/commit",
        data={"import_type": "STUDENT"},
        files={"file": ("students.csv", csv_text, "text/csv")},
        headers=adm_hdr,
    )
    assert r_replay.status_code == 200
    assert r_replay.json()["idempotent_replay"] is True

    # Excel (.xlsx) faculty import with custom column mapping
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Mail", "Teacher Name", "Emp ID", "Dept"])
    ws.append([f"fac1_{sfx}@bulkuniv.edu", "Prof. Ada", f"EMP-{sfx}-1", "Computer Science"])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    mapping = '{"email":"Mail","full_name":"Teacher Name","employee_code":"Emp ID","department":"Dept"}'
    r_xlsx = client.post(
        "/api/v1/onboarding/bulk/commit",
        data={"import_type": "FACULTY", "column_mapping": mapping},
        files={"file": ("faculty.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=adm_hdr,
    )
    assert r_xlsx.status_code == 200, r_xlsx.text
    assert r_xlsx.json()["success_count"] == 1
    fac_tok = r_xlsx.json()["generated_invites"][0]["invite_token"]

    # Reissue pending invites returns fresh tokens for the 2 pending student invites + 1 pending faculty invite
    r_reissue_all = client.post("/api/v1/onboarding/invites/reissue-pending", headers=adm_hdr)
    assert r_reissue_all.status_code == 200
    assert r_reissue_all.json()["count"] == 3
    new_fac_tok = next(i["invite_token"] for i in r_reissue_all.json()["invites"] if i["email"] == f"fac1_{sfx}@bulkuniv.edu")
    assert new_fac_tok != fac_tok

    # Faculty accepts invite -> profile created -> TIMETABLE bulk import works
    r_acc_fac = client.post("/api/v1/onboarding/invites/accept", json={
        "token": new_fac_tok,
        "password": "FacultyBulkPass#123",
    })
    assert r_acc_fac.status_code == 200, r_acc_fac.text

    tt_csv = (
        "day_of_week,start_time,end_time,subject_code,subject_name,credits,subject_type,faculty_employee_code,class_code,room\n"
        f"Monday,09:30,10:25,CS-{sfx},Intro CS,3,THEORY,EMP-{sfx}-1,IT-101,109\n"
    ).encode("utf-8")
    r_tt = client.post(
        "/api/v1/onboarding/bulk/commit",
        data={"import_type": "TIMETABLE"},
        files={"file": ("timetable.csv", tt_csv, "text/csv")},
        headers=adm_hdr,
    )
    assert r_tt.status_code == 200, r_tt.text
    assert r_tt.json()["success_count"] == 1

    # Import history list
    r_jobs = client.get("/api/v1/onboarding/bulk/jobs", headers=adm_hdr)
    assert r_jobs.status_code == 200
    assert len(r_jobs.json()) == 3
