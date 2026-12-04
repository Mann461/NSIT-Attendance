import os
import sys
import datetime
import secrets
import pytest
from sqlalchemy.exc import IntegrityError

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.database import SessionLocal
from app.models.schema import (
    Institution, InstitutionSettings, InstitutionStatus,
    InstitutionMembership, MembershipRole, MembershipStatus,
    InstitutionInvite, InviteStatus,
    User, Class, Student, Faculty, Subject, UsageMetrics,
)
from app.auth.security import hash_password


def test_nsit_seeded_as_first_active_institution():
    db = SessionLocal()
    try:
        nsit = db.query(Institution).filter(Institution.slug == "nsit-ifscs").first()
        assert nsit is not None
        assert nsit.status == InstitutionStatus.ACTIVE.value
        assert nsit.settings is not None
        assert nsit.settings.qr_rotation_seconds == 15

        memberships = db.query(InstitutionMembership).filter(
            InstitutionMembership.institution_id == nsit.id
        ).all()
        assert len(memberships) >= 40
    finally:
        db.close()


def test_global_user_multiple_institutions_different_roles():
    db = SessionLocal()
    try:
        suffix = secrets.token_hex(4)
        inst_a = Institution(
            name=f"College A {suffix}",
            slug=f"college-a-{suffix}",
            official_email=f"admin@collegea-{suffix}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        inst_b = Institution(
            name=f"University B {suffix}",
            slug=f"univ-b-{suffix}",
            official_email=f"admin@univb-{suffix}.edu",
            status=InstitutionStatus.ACTIVE.value,
        )
        db.add_all([inst_a, inst_b])
        db.flush()

        global_user = User(
            email=f"multi_{suffix}@example.edu",
            password_hash=hash_password("StrongPass@123"),
            full_name="Multi Role User",
            role="USER",
            is_platform_admin=False,
        )
        db.add(global_user)
        db.flush()

        m_a = InstitutionMembership(
            user_id=global_user.id,
            institution_id=inst_a.id,
            role=MembershipRole.FACULTY.value,
            status=MembershipStatus.ACTIVE.value,
        )
        m_b = InstitutionMembership(
            user_id=global_user.id,
            institution_id=inst_b.id,
            role=MembershipRole.INSTITUTION_ADMIN.value,
            status=MembershipStatus.ACTIVE.value,
        )
        db.add_all([m_a, m_b])
        db.flush()

        # Same user can hold Faculty profile in inst_a and Student/Faculty profile in inst_b
        fac_a = Faculty(
            institution_id=inst_a.id,
            user_id=global_user.id,
            employee_code="EMP001",
            department="CS",
            abbreviation="MR",
        )
        fac_b = Faculty(
            institution_id=inst_b.id,
            user_id=global_user.id,
            employee_code="EMP001",  # Same employee_code allowed across different institutions
            department="IT",
            abbreviation="MR",
        )
        db.add_all([fac_a, fac_b])

        # Same subject code allowed in inst_a and inst_b
        sub_a = Subject(institution_id=inst_a.id, code="CS101", name="Intro CS")
        sub_b = Subject(institution_id=inst_b.id, code="CS101", name="Intro CS")
        db.add_all([sub_a, sub_b])
        db.commit()

        # Duplicate subject code within SAME institution must fail
        dup_sub = Subject(institution_id=inst_a.id, code="CS101", name="Dup CS")
        db.add(dup_sub)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_invite_cannot_grant_platform_admin():
    db = SessionLocal()
    try:
        nsit = db.query(Institution).filter(Institution.slug == "nsit-ifscs").first()
        bad_invite = InstitutionInvite(
            institution_id=nsit.id,
            email="attacker@example.com",
            role="PLATFORM_ADMIN",
            token_hash=secrets.token_hex(32),
            status=InviteStatus.PENDING.value,
            expires_at=datetime.datetime.utcnow() + datetime.timedelta(days=1),
        )
        db.add(bad_invite)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()
