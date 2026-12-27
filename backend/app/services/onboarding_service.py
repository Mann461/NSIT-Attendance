import datetime
import json
import re
from typing import Optional, Dict, Any
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.database import utc_now, set_tenant_context, clear_tenant_context
from app.auth.security import (
    generate_invite_token, hash_token, hash_password, verify_password,
    generate_temp_password, validate_password_policy,
)
from app.models.schema import (
    Institution, InstitutionSettings, InstitutionStatus,
    InstitutionMembership, MembershipRole, MembershipStatus,
    InstitutionInvite, InviteStatus,
    User, UserSession, Student, Faculty, Class, AuditLog,
)
from app.services.rate_limiter import (
    invite_rate_limiter, INVITE_MAX_REQUESTS, INVITE_WINDOW_SECONDS,
)

ALLOWED_INVITE_ROLES = {
    MembershipRole.INSTITUTION_ADMIN.value,
    MembershipRole.FACULTY.value,
    MembershipRole.STUDENT.value,
}


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug[:80] or "institution"


def register_institution(
    db: Session,
    name: str,
    official_email: str,
    contact_person: str,
    phone: str,
    institution_type: str = "COLLEGE",
    website: Optional[str] = None,
    slug: Optional[str] = None,
    admin_full_name: Optional[str] = None,
    admin_password: Optional[str] = None,
) -> Dict[str, Any]:
    clean_email = official_email.strip().lower()
    email_domain = clean_email.split("@", 1)[1] if "@" in clean_email else None

    base_slug = _slugify(slug or name)
    final_slug = base_slug
    counter = 1
    while db.query(Institution).filter(Institution.slug == final_slug).first():
        counter += 1
        final_slug = f"{base_slug[:70]}-{counter}"

    inst = Institution(
        name=name.strip(),
        slug=final_slug,
        official_email=clean_email,
        email_domain=email_domain,
        institution_type=(institution_type or "COLLEGE").upper(),
        website=website.strip() if website else None,
        contact_person=contact_person.strip(),
        contact_phone=phone.strip(),
        status=InstitutionStatus.PENDING.value,
    )
    db.add(inst)
    db.flush()
    set_tenant_context(db, inst.id, local=False)

    settings_row = InstitutionSettings(
        institution_id=inst.id,
        academic_year="2026-27",
        timezone="Asia/Kolkata",
        qr_rotation_seconds=15,
    )
    db.add(settings_row)

    # Optionally bind or invite the initial Institution Admin (blocked until Platform Admin activates institution)
    raw_invite_token = None
    if admin_password:
        user = db.query(User).filter(User.email == clean_email).first()
        if not user:
            user = User(
                email=clean_email,
                password_hash=hash_password(admin_password),
                full_name=(admin_full_name or contact_person).strip(),
                role=MembershipRole.INSTITUTION_ADMIN.value,
                email_verified=True,
            )
            db.add(user)
            db.flush()
        db.add(InstitutionMembership(
            user_id=user.id,
            institution_id=inst.id,
            role=MembershipRole.INSTITUTION_ADMIN.value,
            status=MembershipStatus.ACTIVE.value,
            is_default=True,
        ))
    else:
        raw_invite_token = generate_invite_token()
        db.add(InstitutionInvite(
            institution_id=inst.id,
            email=clean_email,
            full_name=(admin_full_name or contact_person).strip(),
            role=MembershipRole.INSTITUTION_ADMIN.value,
            token_hash=hash_token(raw_invite_token),
            status=InviteStatus.PENDING.value,
            expires_at=utc_now() + datetime.timedelta(days=14),
        ))

    db.add(AuditLog(
        institution_id=inst.id,
        user_id=None,
        action="INSTITUTION_REGISTERED_PENDING",
        entity="Institution",
        entity_id=str(inst.id),
        details=f"Institution '{inst.name}' ({inst.slug}) registered and awaiting platform approval.",
    ))
    db.commit()
    db.refresh(inst)

    return {
        "institution_id": inst.id,
        "name": inst.name,
        "slug": inst.slug,
        "status": inst.status,
        "admin_invite_token": raw_invite_token,
        "message": "Institution registered with PENDING status. A Platform Administrator must approve it before users can sign in.",
    }


def create_institution_invite(
    db: Session,
    institution_id: int,
    email: str,
    role: str,
    invited_by_user_id: int,
    full_name: Optional[str] = None,
    expires_hours: int = 72,
    metadata: Optional[Dict[str, Any]] = None,
    client_ip: Optional[str] = None,
    bypass_rate_limit: bool = False,
) -> Dict[str, Any]:
    if not bypass_rate_limit:
        allowed, retry_after = invite_rate_limiter.is_allowed(
            f"invite:inst:{institution_id}",
            INVITE_MAX_REQUESTS,
            INVITE_WINDOW_SECONDS,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Invitation rate limit exceeded. Retry after {retry_after} seconds.",
                headers={"Retry-After": str(int(retry_after) or 1)},
            )

    clean_role = (role or "").strip().upper()
    if clean_role not in ALLOWED_INVITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid invitation role. PLATFORM_ADMIN cannot be granted via invitation.",
        )

    clean_email = email.strip().lower()

    # Check if user already has an ACTIVE membership in this institution
    existing_user = db.query(User).filter(User.email == clean_email).first()
    if existing_user:
        existing_m = db.query(InstitutionMembership).filter(
            InstitutionMembership.user_id == existing_user.id,
            InstitutionMembership.institution_id == institution_id,
        ).first()
        if existing_m and existing_m.status == MembershipStatus.ACTIVE.value:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This email already holds an active membership in this institution.",
            )

    # Revoke any superseded PENDING invites for the same (institution_id, email)
    now = utc_now()
    stale_invites = db.query(InstitutionInvite).filter(
        InstitutionInvite.institution_id == institution_id,
        InstitutionInvite.email == clean_email,
        InstitutionInvite.status == InviteStatus.PENDING.value,
    ).all()
    for si in stale_invites:
        si.status = InviteStatus.REVOKED.value
        si.revoked_at = now
        si.revoked_by_user_id = invited_by_user_id

    raw_token = generate_invite_token()
    invite = InstitutionInvite(
        institution_id=institution_id,
        email=clean_email,
        full_name=full_name.strip() if full_name else None,
        role=clean_role,
        token_hash=hash_token(raw_token),
        status=InviteStatus.PENDING.value,
        metadata_json=json.dumps(metadata) if metadata else None,
        invited_by_user_id=invited_by_user_id,
        expires_at=now + datetime.timedelta(hours=expires_hours),
    )
    db.add(invite)
    db.flush()

    db.add(AuditLog(
        institution_id=institution_id,
        user_id=invited_by_user_id,
        action="INVITATION_CREATED",
        entity="InstitutionInvite",
        entity_id=str(invite.id),
        details=f"Issued {clean_role} invitation for {clean_email}",
        ip_address=client_ip,
    ))
    db.commit()
    db.refresh(invite)

    return {
        "invite_id": invite.id,
        "institution_id": invite.institution_id,
        "email": invite.email,
        "full_name": invite.full_name,
        "role": invite.role,
        "status": invite.status,
        "expires_at": invite.expires_at.isoformat(),
        "invite_token": raw_token,
    }


def verify_invite_token(db: Session, raw_token: str) -> Dict[str, Any]:
    token_h = hash_token((raw_token or "").strip())
    set_tenant_context(db, None, is_platform_admin=True, local=False)
    invite = db.query(InstitutionInvite).filter(InstitutionInvite.token_hash == token_h).first()
    if not invite:
        clear_tenant_context(db)
        raise HTTPException(status_code=404, detail="Invalid invitation token.")
    set_tenant_context(db, invite.institution_id, local=False)

    if invite.status == InviteStatus.REVOKED.value:
        raise HTTPException(status_code=400, detail="This invitation has been revoked.")
    if invite.status == InviteStatus.ACCEPTED.value:
        raise HTTPException(status_code=400, detail="This invitation has already been used.")

    now = utc_now()
    if invite.expires_at <= now:
        invite.status = InviteStatus.EXPIRED.value
        db.commit()
        raise HTTPException(status_code=400, detail="This invitation has expired.")

    inst = db.query(Institution).filter(Institution.id == invite.institution_id).first()
    if not inst or inst.status != InstitutionStatus.ACTIVE.value:
        raise HTTPException(
            status_code=403,
            detail="Institution is not currently active.",
        )

    existing_user = db.query(User).filter(User.email == invite.email).first()
    return {
        "valid": True,
        "institution_id": inst.id,
        "institution_name": inst.name,
        "institution_slug": inst.slug,
        "email": invite.email,
        "full_name": invite.full_name,
        "role": invite.role,
        "expires_at": invite.expires_at.isoformat(),
        "existing_account": existing_user is not None,
    }


def accept_invite_token(
    db: Session,
    raw_token: str,
    full_name: Optional[str] = None,
    password: Optional[str] = None,
    client_ip: Optional[str] = None,
) -> Dict[str, Any]:
    token_h = hash_token((raw_token or "").strip())
    set_tenant_context(db, None, is_platform_admin=True, local=False)
    invite = db.query(InstitutionInvite).filter(InstitutionInvite.token_hash == token_h).first()
    if not invite:
        clear_tenant_context(db)
        raise HTTPException(status_code=404, detail="Invalid invitation token.")
    set_tenant_context(db, invite.institution_id, local=False)

    if invite.status == InviteStatus.REVOKED.value:
        raise HTTPException(status_code=400, detail="This invitation has been revoked.")
    if invite.status == InviteStatus.ACCEPTED.value:
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")

    now = utc_now()
    if invite.expires_at <= now:
        invite.status = InviteStatus.EXPIRED.value
        db.commit()
        raise HTTPException(status_code=400, detail="This invitation has expired.")

    inst = db.query(Institution).filter(Institution.id == invite.institution_id).first()
    if not inst or inst.status != InstitutionStatus.ACTIVE.value:
        raise HTTPException(status_code=403, detail="Institution is not active.")

    if invite.role not in ALLOWED_INVITE_ROLES:
        raise HTTPException(status_code=403, detail="Invalid invitation role.")

    user = db.query(User).filter(User.email == invite.email).first()
    if user:
        if not password or not verify_password(password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="An account already exists for this email. Enter your existing account password to link this institution.",
            )
    else:
        policy_err = validate_password_policy(password or "")
        if policy_err:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=policy_err,
            )
        chosen_name = (full_name or invite.full_name or invite.email.split("@")[0]).strip()
        user = User(
            email=invite.email,
            password_hash=hash_password(password),
            full_name=chosen_name,
            role=invite.role,
            email_verified=True,
            is_active=True,
            must_change_password=False,
            password_changed_at=now,
        )
        db.add(user)
        db.flush()

    # Create or reactivate membership
    membership = db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == user.id,
        InstitutionMembership.institution_id == inst.id,
    ).first()
    if membership:
        membership.role = invite.role
        membership.status = MembershipStatus.ACTIVE.value
        membership.suspended_at = None
    else:
        has_any = db.query(InstitutionMembership).filter(InstitutionMembership.user_id == user.id).count() > 0
        membership = InstitutionMembership(
            user_id=user.id,
            institution_id=inst.id,
            role=invite.role,
            status=MembershipStatus.ACTIVE.value,
            is_default=not has_any,
            invited_by_user_id=invite.invited_by_user_id,
        )
        db.add(membership)
        db.flush()

    # Provision Student / Faculty profile from invite metadata if provided
    meta = {}
    if invite.metadata_json:
        try:
            meta = json.loads(invite.metadata_json)
        except Exception:
            meta = {}

    if invite.role == MembershipRole.STUDENT.value:
        existing_stu = db.query(Student).filter(
            Student.institution_id == inst.id,
            Student.user_id == user.id,
        ).first()
        if not existing_stu:
            cls_id = meta.get("class_id")
            if not cls_id and meta.get("class_code"):
                cls_row = db.query(Class).filter(
                    Class.institution_id == inst.id,
                    Class.code == str(meta["class_code"]).strip(),
                ).first()
                if cls_row:
                    cls_id = cls_row.id
            if not cls_id:
                first_cls = db.query(Class).filter(Class.institution_id == inst.id).order_by(Class.id.asc()).first()
                if first_cls:
                    cls_id = first_cls.id
            if cls_id:
                enroll = str(meta.get("enrollment_no") or f"ENR-{inst.id}-{user.id}").strip()
                roll = str(meta.get("roll_no") or f"{user.id:03d}").strip()
                sem = str(meta.get("semester") or "I").strip()
                branch = str(meta.get("branch") or "General").strip()
                db.add(Student(
                    institution_id=inst.id,
                    user_id=user.id,
                    enrollment_no=enroll,
                    roll_no=roll,
                    class_id=int(cls_id),
                    semester=sem,
                    branch=branch,
                ))
    elif invite.role == MembershipRole.FACULTY.value:
        existing_fac = db.query(Faculty).filter(
            Faculty.institution_id == inst.id,
            Faculty.user_id == user.id,
        ).first()
        if not existing_fac:
            emp_code = str(meta.get("employee_code") or f"FAC-{inst.id}-{user.id}").strip()
            dept = str(meta.get("department") or "General").strip()
            abbrev = meta.get("abbreviation")
            db.add(Faculty(
                institution_id=inst.id,
                user_id=user.id,
                employee_code=emp_code,
                department=dept,
                abbreviation=abbrev,
            ))

    invite.status = InviteStatus.ACCEPTED.value
    invite.accepted_at = now
    invite.accepted_by_user_id = user.id

    db.add(AuditLog(
        institution_id=inst.id,
        user_id=user.id,
        action="INVITATION_ACCEPTED",
        entity="InstitutionInvite",
        entity_id=str(invite.id),
        details=f"{user.email} accepted {invite.role} invite for {inst.slug}",
        ip_address=client_ip,
    ))
    db.commit()

    return {
        "status": "ACCEPTED",
        "message": f"Welcome to {inst.name}! Your {invite.role} membership is now active.",
        "institution_id": inst.id,
        "institution_name": inst.name,
        "role": invite.role,
        "email": user.email,
    }


def create_direct_account(
    db: Session,
    institution_id: int,
    email: str,
    full_name: str,
    role: str,
    created_by_user_id: int,
    metadata: Optional[Dict[str, Any]] = None,
    client_ip: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Atomically creates an actual User + InstitutionMembership + Student/Faculty profile
    with a unique cryptographically secure temporary password and must_change_password=True.
    Never stores plaintext passwords in DB or audit logs; returns the temporary password
    once to the authorized institution administrator.
    """
    clean_role = (role or "").strip().upper()
    if clean_role not in ALLOWED_INVITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid role. PLATFORM_ADMIN cannot be granted by institution administrators.",
        )

    clean_email = email.strip().lower()
    clean_name = (full_name or clean_email.split("@")[0]).strip()
    meta = metadata or {}

    existing_user = db.query(User).filter(User.email == clean_email).first()
    if existing_user:
        existing_m = db.query(InstitutionMembership).filter(
            InstitutionMembership.user_id == existing_user.id,
            InstitutionMembership.institution_id == institution_id,
        ).first()
        if existing_m:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"An account with email {clean_email} already belongs to this institution.",
            )

    # Validate student/faculty uniqueness before creating any records
    if clean_role == MembershipRole.STUDENT.value:
        enroll = str(meta.get("enrollment_no") or "").strip()
        if enroll:
            dup_enr = db.query(Student).filter(
                Student.institution_id == institution_id,
                Student.enrollment_no == enroll,
            ).first()
            if dup_enr:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Enrollment number '{enroll}' already exists in this institution.",
                )
        cls_id = meta.get("class_id")
        if cls_id is not None:
            cls = db.query(Class).filter(
                Class.id == int(cls_id),
                Class.institution_id == institution_id,
            ).first()
            if not cls:
                raise HTTPException(status_code=404, detail="Class not found in this institution.")
        else:
            first_cls = db.query(Class).filter(Class.institution_id == institution_id).order_by(Class.id.asc()).first()
            if not first_cls:
                raise HTTPException(
                    status_code=400,
                    detail="Create at least one Class cohort before creating Student accounts.",
                )
            cls_id = first_cls.id
    elif clean_role == MembershipRole.FACULTY.value:
        emp_code = str(meta.get("employee_code") or "").strip()
        if emp_code:
            dup_emp = db.query(Faculty).filter(
                Faculty.institution_id == institution_id,
                Faculty.employee_code == emp_code,
            ).first()
            if dup_emp:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Employee code '{emp_code}' already exists in this institution.",
                )

    temp_password: Optional[str] = None
    is_new_user = existing_user is None
    now = utc_now()

    try:
        if is_new_user:
            temp_password = generate_temp_password(14)
            user = User(
                email=clean_email,
                password_hash=hash_password(temp_password),
                full_name=clean_name,
                role=clean_role,
                email_verified=True,
                is_active=True,
                must_change_password=True,
            )
            db.add(user)
            db.flush()
        else:
            user = existing_user

        has_any = db.query(InstitutionMembership).filter(InstitutionMembership.user_id == user.id).count() > 0
        membership = InstitutionMembership(
            user_id=user.id,
            institution_id=institution_id,
            role=clean_role,
            status=MembershipStatus.ACTIVE.value,
            is_default=not has_any,
            invited_by_user_id=created_by_user_id,
        )
        db.add(membership)
        db.flush()

        profile_id = None
        if clean_role == MembershipRole.STUDENT.value:
            cls_id = meta.get("class_id")
            if not cls_id:
                first_cls = db.query(Class).filter(Class.institution_id == institution_id).order_by(Class.id.asc()).first()
                cls_id = first_cls.id
            enroll = str(meta.get("enrollment_no") or f"ENR-{institution_id}-{user.id}").strip()
            roll = str(meta.get("roll_no") or f"{user.id:03d}").strip()
            sem = str(meta.get("semester") or "I").strip()
            branch = str(meta.get("branch") or "General").strip()
            stu = Student(
                institution_id=institution_id,
                user_id=user.id,
                enrollment_no=enroll,
                roll_no=roll,
                class_id=int(cls_id),
                semester=sem,
                branch=branch,
            )
            db.add(stu)
            db.flush()
            profile_id = stu.id
        elif clean_role == MembershipRole.FACULTY.value:
            emp_code = str(meta.get("employee_code") or f"FAC-{institution_id}-{user.id}").strip()
            dept = str(meta.get("department") or "General").strip()
            abbrev = meta.get("abbreviation") or None
            fac = Faculty(
                institution_id=institution_id,
                user_id=user.id,
                employee_code=emp_code,
                department=dept,
                abbreviation=abbrev,
            )
            db.add(fac)
            db.flush()
            profile_id = fac.id

        # IMPORTANT: Never include temporary_password in AuditLog details!
        db.add(AuditLog(
            institution_id=institution_id,
            user_id=created_by_user_id,
            action="ACCOUNT_CREATED_DIRECT",
            entity="User",
            entity_id=str(user.id),
            details=(
                f"Created {clean_role} account for {clean_email} "
                f"({'new user with mandatory password change' if is_new_user else 'linked existing global user'})"
            ),
            ip_address=client_ip,
        ))
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Account creation rolled back safely due to error: {type(exc).__name__}",
        )

    return {
        "user_id": user.id,
        "membership_id": membership.id,
        "profile_id": profile_id,
        "institution_id": institution_id,
        "email": clean_email,
        "full_name": user.full_name,
        "role": clean_role,
        "status": "ACTIVE",
        "is_new_account": is_new_user,
        "must_change_password": bool(user.must_change_password),
        "temporary_password": temp_password,
        "created_at": now.isoformat(),
    }


def admin_reset_member_password(
    db: Session,
    institution_id: int,
    membership_id: int,
    actor_user_id: int,
    client_ip: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Issues a fresh cryptographically secure temporary password for an institution member,
    forces first-login password change, and revokes active sessions.
    Never logs plaintext passwords.
    """
    m = db.query(InstitutionMembership).filter(
        InstitutionMembership.id == membership_id,
        InstitutionMembership.institution_id == institution_id,
    ).first()
    if not m:
        raise HTTPException(status_code=404, detail="Membership not found in this institution.")

    user = db.query(User).filter(User.id == m.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    if user.is_platform_admin and user.id != actor_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institution administrators cannot reset a Platform Administrator's password.",
        )

    temp_password = generate_temp_password(14)
    now = utc_now()
    user.password_hash = hash_password(temp_password)
    user.must_change_password = True

    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.revoked_at.is_(None),
    ).update({UserSession.revoked_at: now}, synchronize_session=False)

    db.add(AuditLog(
        institution_id=institution_id,
        user_id=actor_user_id,
        action="ADMIN_PASSWORD_RESET",
        entity="User",
        entity_id=str(user.id),
        details=f"Temporary password reset issued for {user.email}; must_change_password enforced.",
        ip_address=client_ip,
    ))
    db.commit()

    return {
        "user_id": user.id,
        "membership_id": m.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": m.role,
        "temporary_password": temp_password,
        "must_change_password": True,
        "reset_at": now.isoformat(),
    }


def suspend_or_reactivate_membership(
    db: Session,
    institution_id: int,
    membership_id: int,
    new_status: str,
    actor_user_id: int,
    client_ip: Optional[str] = None,
) -> InstitutionMembership:
    m = db.query(InstitutionMembership).filter(
        InstitutionMembership.id == membership_id,
        InstitutionMembership.institution_id == institution_id,
    ).first()
    if not m:
        raise HTTPException(status_code=404, detail="Membership not found in this institution.")

    if new_status == MembershipStatus.SUSPENDED.value:
        if m.user_id == actor_user_id:
            raise HTTPException(status_code=400, detail="You cannot suspend your own active membership.")
        m.status = MembershipStatus.SUSPENDED.value
        m.suspended_at = utc_now()
        # Revoke active sessions for this user in this institution
        db.query(UserSession).filter(
            UserSession.user_id == m.user_id,
            UserSession.institution_id == institution_id,
            UserSession.revoked_at.is_(None),
        ).update({UserSession.revoked_at: utc_now()}, synchronize_session=False)
        action = "MEMBERSHIP_SUSPENDED"
    else:
        m.status = MembershipStatus.ACTIVE.value
        m.suspended_at = None
        action = "MEMBERSHIP_REACTIVATED"

    db.add(AuditLog(
        institution_id=institution_id,
        user_id=actor_user_id,
        action=action,
        entity="InstitutionMembership",
        entity_id=str(m.id),
        details=f"Membership #{m.id} (user_id={m.user_id}) set to {m.status}",
        ip_address=client_ip,
    ))
    db.commit()
    db.refresh(m)
    return m
