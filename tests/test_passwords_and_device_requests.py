import os
import sys
import secrets
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.main import app
from app.database import SessionLocal
from app.models.schema import User, AuditLog, PasswordResetToken, Student, Device
from app.auth.security import (
    generate_temp_password,
    validate_password_policy,
    hash_password,
    hash_token,
    sanitize_csv_cell,
)
from app.services.rate_limiter import auth_rate_limiter

client = TestClient(app)


def _create_platform_admin_headers() -> dict:
    db = SessionLocal()
    try:
        email = f"pa_pwd_{secrets.token_hex(4)}@smartattend.io"
        u = User(
            email=email,
            password_hash=hash_password("PlatAdmin@123"),
            full_name="Platform Admin",
            role="PLATFORM_ADMIN",
            is_platform_admin=True,
            email_verified=True,
            must_change_password=False,
        )
        db.add(u)
        db.commit()
    finally:
        db.close()

    auth_rate_limiter.reset()
    r = client.post("/api/v1/auth/login", json={"email_or_enrollment": email, "password": "PlatAdmin@123"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _create_active_institution(sfx: str, pa_hdr: dict):
    r_reg = client.post("/api/v1/institutions/register", json={
        "name": f"Test College {sfx}",
        "official_email": f"admin@tc-{sfx}.edu",
        "contact_person": "Dean Test",
        "phone": "+91-9800000001",
        "admin_password": "CollegeAdmin@123",
    })
    assert r_reg.status_code == 200, r_reg.text
    inst_id = r_reg.json()["institution_id"]
    r_act = client.post(
        f"/api/v1/platform/institutions/{inst_id}/status",
        json={"status": "ACTIVE"},
        headers=pa_hdr,
    )
    assert r_act.status_code == 200
    r_adm = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": f"admin@tc-{sfx}.edu",
        "password": "CollegeAdmin@123",
    })
    assert r_adm.status_code == 200
    adm_hdr = {"Authorization": f"Bearer {r_adm.json()['access_token']}"}
    r_cls = client.post("/api/v1/institutions/current/classes", json={
        "name": "B.Tech CSE",
        "code": f"CSE-{sfx}",
        "semester": "I",
        "room_no": "101",
        "academic_year": "2026-27",
        "term_start": "2026-07-01",
        "term_end": "2026-12-31",
    }, headers=adm_hdr)
    assert r_cls.status_code == 200
    return inst_id, adm_hdr, r_cls.json()["id"]


def test_temp_password_generator_and_policy():
    pwds = {generate_temp_password(14) for _ in range(50)}
    assert len(pwds) == 50, "Every generated password must be unique"
    for p in pwds:
        assert len(p) == 14
        assert validate_password_policy(p) is None
    assert validate_password_policy("short") is not None
    assert validate_password_policy("alllowercase1!") is not None
    assert validate_password_policy("ALLUPPERCASE1!") is not None
    assert validate_password_policy("NoDigitsHere!!") is not None
    assert validate_password_policy("NoSpecial12345") is not None


def test_direct_account_creation_first_login_password_change_and_audit_safety():
    auth_rate_limiter.reset()
    pa_hdr = _create_platform_admin_headers()
    sfx = secrets.token_hex(4)
    inst_id, adm_hdr, cls_id = _create_active_institution(sfx, pa_hdr)

    stu_email = f"direct_stu_{sfx}@tc.edu"
    r_create = client.post("/api/v1/onboarding/accounts/direct", json={
        "email": stu_email,
        "full_name": "Direct Student",
        "role": "STUDENT",
        "enrollment_no": f"DIR-{sfx}-01",
        "roll_no": "001",
        "class_id": cls_id,
        "semester": "I",
        "branch": "CSE",
    }, headers=adm_hdr)
    assert r_create.status_code == 200, r_create.text
    created = r_create.json()
    temp_pwd = created["temporary_password"]
    assert temp_pwd and validate_password_policy(temp_pwd) is None
    assert created["must_change_password"] is True

    # Ensure temporary password is NEVER stored in AuditLog or DB plaintext
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == stu_email).first()
        assert u is not None
        assert u.password_hash != temp_pwd
        assert u.must_change_password is True
        logs = db.query(AuditLog).filter(AuditLog.institution_id == inst_id).all()
        for lg in logs:
            assert temp_pwd not in (lg.details or ""), "Password must never appear in audit logs"
    finally:
        db.close()

    # Duplicate email rejected cleanly
    r_dup = client.post("/api/v1/onboarding/accounts/direct", json={
        "email": stu_email,
        "full_name": "Dup Student",
        "role": "STUDENT",
        "enrollment_no": f"DIR-{sfx}-99",
        "class_id": cls_id,
    }, headers=adm_hdr)
    assert r_dup.status_code == 409

    # First login succeeds with must_change_password=True
    r_login = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": stu_email,
        "password": temp_pwd,
    })
    assert r_login.status_code == 200, r_login.text
    login_data = r_login.json()
    assert login_data["must_change_password"] is True
    assert login_data["user"]["must_change_password"] is True
    tmp_hdr = {"Authorization": f"Bearer {login_data['access_token']}"}

    # Dashboard/protected APIs MUST be blocked until password is changed
    r_blocked = client.get("/api/v1/dashboard/student", headers=tmp_hdr)
    assert r_blocked.status_code == 403
    assert "PASSWORD_CHANGE_REQUIRED" in r_blocked.json()["detail"]

    # /auth/me remains accessible
    assert client.get("/api/v1/auth/me", headers=tmp_hdr).status_code == 200

    # Same password rejected
    assert client.post("/api/v1/auth/change-password", json={
        "current_password": temp_pwd,
        "new_password": temp_pwd,
    }, headers=tmp_hdr).status_code == 400

    # Weak passwords rejected (short -> 422 Pydantic validation, policy miss -> 400)
    assert client.post("/api/v1/auth/change-password", json={
        "current_password": temp_pwd,
        "new_password": "weak",
    }, headers=tmp_hdr).status_code in (400, 422)
    assert client.post("/api/v1/auth/change-password", json={
        "current_password": temp_pwd,
        "new_password": "alllowercase",
    }, headers=tmp_hdr).status_code == 400

    # Valid password change clears flag and revokes old temp token
    new_pwd = "MyStrongPass#2026"
    r_chg = client.post("/api/v1/auth/change-password", json={
        "current_password": temp_pwd,
        "new_password": new_pwd,
    }, headers=tmp_hdr)
    assert r_chg.status_code == 200, r_chg.text
    assert r_chg.json()["must_change_password"] is False
    fresh_hdr = {"Authorization": f"Bearer {r_chg.json()['access_token']}"}

    # Old token revoked
    assert client.get("/api/v1/auth/me", headers=tmp_hdr).status_code == 401

    # Dashboard now accessible!
    assert client.get("/api/v1/dashboard/student", headers=fresh_hdr).status_code == 200

    # Admin password reset issues new unique temp password and re-enforces must_change_password
    r_rst = client.post(
        f"/api/v1/onboarding/members/{created['membership_id']}/reset-password",
        headers=adm_hdr,
    )
    assert r_rst.status_code == 200, r_rst.text
    rst_pwd = r_rst.json()["temporary_password"]
    assert rst_pwd != temp_pwd and validate_password_policy(rst_pwd) is None
    assert client.get("/api/v1/dashboard/student", headers=fresh_hdr).status_code == 401


def test_bulk_direct_import_unique_temp_passwords_and_device_replacement_requests():
    auth_rate_limiter.reset()
    pa_hdr = _create_platform_admin_headers()
    sfx_a = secrets.token_hex(4)
    sfx_b = secrets.token_hex(4)
    inst_a, adm_a_hdr, cls_a = _create_active_institution(sfx_a, pa_hdr)
    inst_b, adm_b_hdr, cls_b = _create_active_institution(sfx_b, pa_hdr)

    csv_bytes = (
        "email,full_name,enrollment_no,roll_no,class_code,semester,branch\n"
        f"s1_{sfx_a}@tca.edu,One Student,EA-{sfx_a}-1,001,CSE-{sfx_a},I,CSE\n"
        f"s2_{sfx_a}@tca.edu,Two Student,EA-{sfx_a}-2,002,CSE-{sfx_a},I,CSE\n"
        f"s1_{sfx_a}@tca.edu,Dup Student,EA-{sfx_a}-3,003,CSE-{sfx_a},I,CSE\n"
        "bad-email,Bad Student,EA-BAD,004,CSE-{sfx_a},I,CSE\n"
    ).encode("utf-8")

    r_bulk = client.post(
        "/api/v1/onboarding/bulk/commit",
        data={"import_type": "STUDENT", "onboarding_mode": "direct"},
        files={"file": ("students.csv", csv_bytes, "text/csv")},
        headers=adm_a_hdr,
    )
    assert r_bulk.status_code == 200, r_bulk.text
    bulk_data = r_bulk.json()
    assert bulk_data["success_count"] == 2
    assert bulk_data["skipped_count"] == 2
    creds = bulk_data["generated_credentials"]
    assert len(creds) == 2
    assert creds[0]["temporary_password"] != creds[1]["temporary_password"]
    assert all(c["must_change_password"] is True for c in creds)

    # Unsupported file extension rejected
    r_bad_ext = client.post(
        "/api/v1/onboarding/bulk/preview",
        data={"import_type": "STUDENT"},
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        headers=adm_a_hdr,
    )
    assert r_bad_ext.status_code == 400

    # Student 1 logs in, changes temp password, registers device, submits replacement request
    s1_email = creds[0]["email"]
    s1_tmp = creds[0]["temporary_password"]
    r_l = client.post("/api/v1/auth/login", json={"email_or_enrollment": s1_email, "password": s1_tmp})
    assert r_l.status_code == 200
    r_c = client.post("/api/v1/auth/change-password", json={
        "current_password": s1_tmp,
        "new_password": "StudentNewPass#99",
    }, headers={"Authorization": f"Bearer {r_l.json()['access_token']}"})
    assert r_c.status_code == 200
    s1_hdr = {"Authorization": f"Bearer {r_c.json()['access_token']}"}

    r_dev = client.post("/api/v1/devices/register", json={}, headers=s1_hdr)
    assert r_dev.status_code == 200
    d1_tok = r_dev.json()["device_token"]
    d1_sec = r_dev.json()["device_secret"]

    # Persistence check across status calls
    r_st = client.get("/api/v1/devices/status", headers={
        **s1_hdr,
        "X-Device-Token": d1_tok,
        "X-Device-Secret": d1_sec,
    })
    assert r_st.status_code == 200
    assert r_st.json()["is_current_device_trusted"] is True

    # Student submits device replacement request
    r_req = client.post("/api/v1/devices/requests", json={
        "reason": "Phone screen damaged, switching to replacement device",
    }, headers=s1_hdr)
    assert r_req.status_code == 200, r_req.text
    req_id = r_req.json()["id"]

    # Cross-tenant isolation: Inst B admin CANNOT view or approve Inst A's request
    assert client.post(
        f"/api/v1/devices/requests/{req_id}/review",
        json={"decision": "APPROVE"},
        headers=adm_b_hdr,
    ).status_code == 404
    assert all(x["id"] != req_id for x in client.get("/api/v1/devices/requests", headers=adm_b_hdr).json())

    # Inst A admin approves replacement request -> old device revoked
    r_rev = client.post(
        f"/api/v1/devices/requests/{req_id}/review",
        json={"decision": "APPROVE", "review_note": "ID verified at registrar desk"},
        headers=adm_a_hdr,
    )
    assert r_rev.status_code == 200, r_rev.text
    assert r_rev.json()["revoked_count"] == 1

    # Old device now rejected
    r_old = client.get("/api/v1/devices/status", headers={
        **s1_hdr,
        "X-Device-Token": d1_tok,
        "X-Device-Secret": d1_sec,
    })
    assert r_old.status_code == 200
    assert r_old.json()["has_trusted_device"] is False
    assert r_old.json()["status"] == "REVOKED"

    # Student can now bind replacement device cleanly
    r_dev2 = client.post("/api/v1/devices/register", json={}, headers=s1_hdr)
    assert r_dev2.status_code == 200
    assert r_dev2.json()["device_token"] != d1_tok


def test_forgot_password_enumeration_guard_and_csv_sanitization_and_hex_validation():
    auth_rate_limiter.reset()
    r1 = client.post("/api/v1/auth/forgot-password", json={"email": "nobody@nonexistent.edu"})
    r2 = client.post("/api/v1/auth/forgot-password", json={"email": "admin@nsit.ac.in"})
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["message"] == r2.json()["message"]

    assert sanitize_csv_cell("=CMD|' /C calc'!A0").startswith("'")
    assert sanitize_csv_cell("+1+1").startswith("'")
    assert sanitize_csv_cell("@SUM(A1)").startswith("'")
    assert sanitize_csv_cell("Normal Name") == "Normal Name"

    # Invalid hex color & javascript: logo URL rejected
    r_adm = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": "admin@nsit.ac.in",
        "password": "Admin@123",
    })
    adm_hdr = {"Authorization": f"Bearer {r_adm.json()['access_token']}"}
    assert client.patch("/api/v1/institutions/current/settings", json={
        "primary_color": "red;background:url(evil)",
    }, headers=adm_hdr).status_code == 400
    assert client.patch("/api/v1/institutions/current/settings", json={
        "logo_url": "javascript:alert(1)",
    }, headers=adm_hdr).status_code == 400
