import os
import sys
import datetime
import secrets
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.main import app
from app.database import SessionLocal, utc_now
from app.models.schema import (
    Institution, InstitutionSettings, InstitutionStatus,
    InstitutionMembership, MembershipRole, MembershipStatus,
    User, Class, Student, Faculty, Subject, TimetableEntry,
    ScheduledLecture, AttendanceSession,
)
from app.auth.security import hash_password
from app.services.rate_limiter import auth_rate_limiter

client = TestClient(app)


def _setup_two_institutions():
    db = SessionLocal()
    try:
        sfx = secrets.token_hex(4)
        inst_a = Institution(
            name=f"Alpha College {sfx}",
            slug=f"alpha-{sfx}",
            official_email=f"admin@alpha-{sfx}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        inst_b = Institution(
            name=f"Beta Univ {sfx}",
            slug=f"beta-{sfx}",
            official_email=f"admin@beta-{sfx}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        db.add_all([inst_a, inst_b])
        db.flush()

        db.add_all([
            InstitutionSettings(institution_id=inst_a.id, academic_year="2026-27"),
            InstitutionSettings(institution_id=inst_b.id, academic_year="2026-27"),
        ])

        multi_user = User(
            email=f"prof_{sfx}@example.edu",
            password_hash=hash_password("SecurePass@123"),
            full_name="Dr. Multi Tenant",
            role="USER",
            email_verified=True,
        )
        b_only_user = User(
            email=f"beta_admin_{sfx}@example.edu",
            password_hash=hash_password("SecurePass@123"),
            full_name="Beta Admin",
            role="USER",
            email_verified=True,
        )
        db.add_all([multi_user, b_only_user])
        db.flush()

        db.add_all([
            InstitutionMembership(
                user_id=multi_user.id,
                institution_id=inst_a.id,
                role=MembershipRole.FACULTY.value,
                status=MembershipStatus.ACTIVE.value,
            ),
            InstitutionMembership(
                user_id=multi_user.id,
                institution_id=inst_b.id,
                role=MembershipRole.INSTITUTION_ADMIN.value,
                status=MembershipStatus.ACTIVE.value,
            ),
            InstitutionMembership(
                user_id=b_only_user.id,
                institution_id=inst_b.id,
                role=MembershipRole.INSTITUTION_ADMIN.value,
                status=MembershipStatus.ACTIVE.value,
            ),
        ])

        cls_b = Class(
            institution_id=inst_b.id,
            name="Beta Class 1",
            code="BETA-1",
            semester="I",
            room_no="B101",
            academic_year="2026-27",
            term_start=datetime.date(2026, 7, 1),
            term_end=datetime.date(2026, 12, 31),
        )
        db.add(cls_b)
        db.flush()

        fac_b = Faculty(
            institution_id=inst_b.id,
            user_id=b_only_user.id,
            employee_code=f"BEMP-{sfx}",
            department="CSE",
            abbreviation="BA",
        )
        sub_b = Subject(
            institution_id=inst_b.id,
            code=f"BCS-{sfx}",
            name="Beta Subject",
        )
        db.add_all([fac_b, sub_b])
        db.flush()

        tt_b = TimetableEntry(
            institution_id=inst_b.id,
            class_id=cls_b.id,
            subject_id=sub_b.id,
            faculty_id=fac_b.id,
            day_of_week=0,
            start_time=datetime.time(9, 0),
            end_time=datetime.time(10, 0),
            room="B101",
            effective_from=datetime.date(2026, 1, 1),
            effective_until=datetime.date(2026, 12, 31),
        )
        db.add(tt_b)
        db.flush()

        lec_b = ScheduledLecture(
            institution_id=inst_b.id,
            timetable_id=tt_b.id,
            date=datetime.date(2026, 10, 14),
            scheduled_start=datetime.time(9, 0),
            scheduled_end=datetime.time(10, 0),
            status="ACTIVE",
        )
        db.add(lec_b)
        db.flush()

        sess_b = AttendanceSession(
            institution_id=inst_b.id,
            scheduled_lecture_id=lec_b.id,
            token=f"beta_tok_{sfx}",
            status="ACTIVE",
            opened_at=utc_now(),
            duration_minutes=30,
            presence_code="5555",
            presence_code_expires_at=utc_now() + datetime.timedelta(minutes=30),
        )
        db.add(sess_b)
        db.commit()
        return {
            "inst_a_id": inst_a.id,
            "inst_b_id": inst_b.id,
            "multi_email": multi_user.email,
            "b_only_email": b_only_user.email,
            "cls_b_id": cls_b.id,
            "lec_b_id": lec_b.id,
            "sess_b_id": sess_b.id,
        }
    finally:
        db.close()


def test_multi_institution_login_selection_and_refresh_and_logout():
    auth_rate_limiter.reset()
    env = _setup_two_institutions()

    # 1. Login with user belonging to 2 institutions -> requires_institution_selection
    r_login = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": env["multi_email"],
        "password": "SecurePass@123",
    })
    assert r_login.status_code == 200
    body = r_login.json()
    assert body["requires_institution_selection"] is True
    assert len(body["memberships"]) == 2
    sel_tok = body["access_token"]

    # Selection-scoped token cannot access protected institution endpoints
    r_denied = client.get("/api/v1/timetable/schedule", headers={"Authorization": f"Bearer {sel_tok}"})
    assert r_denied.status_code == 403

    # 2. Select Institution A (FACULTY role)
    r_sel_a = client.post(
        "/api/v1/auth/select-institution",
        json={"institution_id": env["inst_a_id"]},
        headers={"Authorization": f"Bearer {sel_tok}"},
    )
    assert r_sel_a.status_code == 200
    tok_a = r_sel_a.json()["access_token"]
    ref_a = r_sel_a.json()["refresh_token"]
    assert r_sel_a.json()["active_role"] == "FACULTY"
    assert r_sel_a.json()["active_institution"]["id"] == env["inst_a_id"]

    # 3. Spoofing X-Institution-Id header to Institution B must be rejected
    r_spoof = client.get(
        "/api/v1/timetable/schedule",
        headers={"Authorization": f"Bearer {tok_a}", "X-Institution-Id": str(env["inst_b_id"])},
    )
    assert r_spoof.status_code == 403

    # 4. Institution A token cannot access Institution B session/lecture/class/WebSocket
    assert client.get(
        f"/api/v1/attendance/session/{env['sess_b_id']}/details",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).status_code == 404
    assert client.get(
        f"/api/v1/dashboard/admin?class_id={env['cls_b_id']}",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).status_code == 404
    with pytest.raises(WebSocketDisconnect) as ws_exc:
        with client.websocket_connect(f"/ws/attendance/{env['sess_b_id']}?token={tok_a}"):
            pass
    assert ws_exc.value.code == 1008

    # 5. Refresh token rotation invalidates old refresh token
    r_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_a})
    assert r_ref.status_code == 200
    new_tok_a = r_ref.json()["access_token"]
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": ref_a}).status_code == 401

    # 6. Logout revokes active session jti immediately
    r_out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {new_tok_a}"})
    assert r_out.status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_tok_a}"}).status_code == 401


def test_http_query_param_jwt_rejected_and_login_rate_limited():
    auth_rate_limiter.reset()
    r_login = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": "admin@nsit.ac.in",
        "password": "Admin@123",
    })
    assert r_login.status_code == 200
    tok = r_login.json()["access_token"]

    # Query-param JWT must NOT be accepted on HTTP endpoints (use fresh client with no cookies)
    anon_client = TestClient(app)
    r_qp = anon_client.get(f"/api/v1/auth/me?token={tok}")
    assert r_qp.status_code == 401

    # Login brute-force rate limit triggers 429
    for _ in range(10):
        client.post("/api/v1/auth/login", json={
            "email_or_enrollment": "ratelimit_probe@nsit.ac.in",
            "password": "WrongPassword!",
        })
    r_429 = client.post("/api/v1/auth/login", json={
        "email_or_enrollment": "ratelimit_probe@nsit.ac.in",
        "password": "WrongPassword!",
    })
    assert r_429.status_code == 429
    auth_rate_limiter.reset()
