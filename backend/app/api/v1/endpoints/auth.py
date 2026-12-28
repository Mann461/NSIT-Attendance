import datetime
import secrets
from typing import Any, Optional, List
from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db, utc_now, set_tenant_context, clear_tenant_context
from app.models.schema import (
    User, Student, Faculty, Device, UserSession, AuditLog, PasswordResetToken,
    Institution, InstitutionStatus, InstitutionMembership, MembershipRole, MembershipStatus,
)
from app.schemas.pydantic_models import (
    LoginRequest, SelectInstitutionRequest, RefreshTokenRequest,
    TokenResponse, UserResponse, InstitutionSummary, MembershipSummary,
    StudentResponse, FacultyResponse,
    ChangePasswordRequest, ForgotPasswordRequest, ResetPasswordRequest,
)
from app.auth.security import (
    verify_and_check_rehash, hash_password, create_access_token,
    decode_access_token, generate_refresh_token, hash_token,
    generate_password_reset_token, validate_password_policy,
)
from app.auth.deps import (
    get_current_user,
    get_current_user_payload,
    extract_bearer_or_cookie_token,
)
from app.services.rate_limiter import (
    auth_rate_limiter,
    LOGIN_ACCOUNT_MAX_REQUESTS, LOGIN_ACCOUNT_WINDOW_SECONDS,
    LOGIN_IP_MAX_REQUESTS, LOGIN_IP_WINDOW_SECONDS,
)

router = APIRouter()


def _serialize_institution(inst: Optional[Institution]) -> Optional[InstitutionSummary]:
    if not inst:
        return None
    s = inst.settings
    return InstitutionSummary(
        id=inst.id,
        name=inst.name,
        slug=inst.slug,
        institution_type=inst.institution_type,
        logo_url=inst.logo_url,
        status=inst.status,
        academic_year=s.academic_year if s else "2026-27",
        primary_color=s.primary_color if s else "#2563eb",
        accent_color=s.accent_color if s else "#4f46e5",
        min_attendance_threshold=s.min_attendance_threshold if s else 75,
        qr_rotation_seconds=s.qr_rotation_seconds if s else 15,
    )


def _get_user_active_memberships(db: Session, user_id: int) -> List[InstitutionMembership]:
    return (
        db.query(InstitutionMembership)
        .join(Institution, Institution.id == InstitutionMembership.institution_id)
        .filter(
            InstitutionMembership.user_id == user_id,
            InstitutionMembership.status == MembershipStatus.ACTIVE.value,
            Institution.status == InstitutionStatus.ACTIVE.value,
        )
        .order_by(InstitutionMembership.is_default.desc(), InstitutionMembership.id.asc())
        .all()
    )


def _serialize_memberships(memberships: List[InstitutionMembership]) -> List[MembershipSummary]:
    return [
        MembershipSummary(
            id=m.id,
            institution_id=m.institution_id,
            institution_name=m.institution.name,
            institution_slug=m.institution.slug,
            institution_logo_url=m.institution.logo_url,
            role=m.role,
            status=m.status,
            is_default=bool(m.is_default),
            cr_class_id=m.cr_class_id,
            cr_class_name=m.cr_class.name if getattr(m, "cr_class", None) else None,
            cr_class_code=m.cr_class.code if getattr(m, "cr_class", None) else None,
        )
        for m in memberships
    ]


def _build_user_response(
    db: Session,
    user: User,
    active_institution: Optional[Institution],
    active_role: Optional[str],
    memberships: List[Any],
    inst_summary: Optional[InstitutionSummary] = None,
) -> UserResponse:
    stu_prof = None
    fac_prof = None
    if active_institution:
        stu = db.query(Student).filter(
            Student.user_id == user.id,
            Student.institution_id == active_institution.id,
        ).first()
        if stu:
            stu_prof = StudentResponse.model_validate(stu)
        fac = db.query(Faculty).filter(
            Faculty.user_id == user.id,
            Faculty.institution_id == active_institution.id,
        ).first()
        if fac:
            fac_prof = FacultyResponse.model_validate(fac)

    # Map legacy role label smoothly for existing callers while keeping active_role authoritative
    legacy_role = active_role or ("PLATFORM_ADMIN" if user.is_platform_admin else user.role)
    if legacy_role == MembershipRole.INSTITUTION_ADMIN.value and user.role == "ADMIN":
        legacy_role = "ADMIN"

    serialized_memberships = (
        memberships
        if (memberships and isinstance(memberships[0], MembershipSummary))
        else _serialize_memberships(memberships)
    )
    resolved_inst_summary = (
        inst_summary if inst_summary is not None else _serialize_institution(active_institution)
    )

    active_cr_m = (
        next(
            (
                m
                for m in memberships
                if (
                    (m.institution_id if hasattr(m, "institution_id") else None) == active_institution.id
                    and (m.role if hasattr(m, "role") else None) == MembershipRole.CLASS_CR.value
                )
            ),
            None,
        )
        if active_institution and active_role == MembershipRole.CLASS_CR.value
        else None
    )

    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=legacy_role,
        is_platform_admin=bool(user.is_platform_admin),
        email_verified=bool(user.email_verified),
        must_change_password=bool(getattr(user, "must_change_password", False)),
        active_institution=resolved_inst_summary,
        active_role=active_role,
        cr_class_id=(
            active_cr_m.cr_class_id if active_cr_m is not None else None
        ),
        cr_class_name=(
            active_cr_m.cr_class_name
            if active_cr_m is not None and hasattr(active_cr_m, "cr_class_name")
            else (active_cr_m.cr_class.name if active_cr_m is not None and getattr(active_cr_m, "cr_class", None) else None)
        ),
        cr_class_code=(
            active_cr_m.cr_class_code
            if active_cr_m is not None and hasattr(active_cr_m, "cr_class_code")
            else (active_cr_m.cr_class.code if active_cr_m is not None and getattr(active_cr_m, "cr_class", None) else None)
        ),
        memberships=serialized_memberships,
        student_profile=stu_prof,
        faculty_profile=fac_prof,
    )


def _issue_session_tokens(
    db: Session,
    user: User,
    institution: Optional[Institution],
    active_role: str,
    response: Response,
    request: Request,
    memberships: List[Any],
) -> dict:
    # Serialize cross-institution memberships BEFORE narrowing RLS and committing
    memberships_payload = (
        memberships
        if (memberships and isinstance(memberships[0], MembershipSummary))
        else _serialize_memberships(memberships)
    )

    # Establish active tenant / platform context before touching RLS-protected Student/Device/Settings rows
    set_tenant_context(
        db,
        institution.id if institution else None,
        is_platform_admin=(institution is None and bool(user.is_platform_admin)),
        local=False,
    )
    active_inst_summary = _serialize_institution(institution)
    jti = secrets.token_urlsafe(16)
    refresh_raw = generate_refresh_token()
    now = utc_now()
    expires_at = now + datetime.timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    user_sess = UserSession(
        user_id=user.id,
        institution_id=institution.id if institution else None,
        jti=jti,
        refresh_token_hash=hash_token(refresh_raw),
        expires_at=expires_at,
        ip_address=client_ip,
        user_agent=user_agent,
    )
    db.add(user_sess)
    db.commit()

    claims = {
        "sub": str(user.id),
        "jti": jti,
        "role": active_role,
        "is_platform_admin": bool(user.is_platform_admin),
        "scope": "access",
    }
    if institution is not None:
        claims["institution_id"] = institution.id

    access_token = create_access_token(claims)

    # Refresh existing bound device cookie ONLY if caller already presented the matching device token
    if institution and active_role == MembershipRole.STUDENT.value:
        student = db.query(Student).filter(
            Student.user_id == user.id,
            Student.institution_id == institution.id,
        ).first()
        if student:
            active_dev = db.query(Device).filter(
                Device.institution_id == institution.id,
                Device.student_id == student.id,
                Device.status == "ACTIVE",
            ).first()
            incoming_token = request.cookies.get("smartattend_device_id")
            if active_dev and incoming_token == active_dev.device_token:
                response.set_cookie(
                    key="smartattend_device_id",
                    value=active_dev.device_token,
                    max_age=365 * 24 * 3600,
                    httponly=True,
                    secure=settings.COOKIE_SECURE,
                    samesite=settings.COOKIE_SAMESITE,
                )

    response.set_cookie(
        key="smartattend_session",
        value=access_token,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
    )
    response.set_cookie(
        key="smartattend_refresh",
        value=refresh_raw,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_raw,
        "token_type": "bearer",
        "requires_institution_selection": False,
        "must_change_password": bool(getattr(user, "must_change_password", False)),
        "active_institution": active_inst_summary,
        "active_role": active_role,
        "memberships": memberships_payload,
        "user": _build_user_response(
            db, user, institution, active_role, memberships_payload, inst_summary=active_inst_summary
        ),
    }


@router.post("/login", response_model=TokenResponse)
def login(
    req: LoginRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    query_str = req.email_or_enrollment.strip()
    client_ip = request.client.host if request.client else "unknown"

    # Rate limit login by account identifier and client IP
    acct_allowed, acct_retry = auth_rate_limiter.is_allowed(
        f"login_acct:{query_str.lower()}",
        LOGIN_ACCOUNT_MAX_REQUESTS,
        LOGIN_ACCOUNT_WINDOW_SECONDS,
    )
    if not acct_allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many login attempts. Retry after {acct_retry} seconds.",
            headers={"Retry-After": str(int(acct_retry) or 1)},
        )

    ip_allowed, ip_retry = auth_rate_limiter.is_allowed(
        f"login_ip:{client_ip}",
        LOGIN_IP_MAX_REQUESTS,
        LOGIN_IP_WINDOW_SECONDS,
    )
    if not ip_allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many login attempts from this network. Retry after {ip_retry} seconds.",
            headers={"Retry-After": str(int(ip_retry) or 1)},
        )

    # Resolve target institution if explicitly specified
    target_inst: Optional[Institution] = None
    if req.institution_id is not None:
        target_inst = db.query(Institution).filter(Institution.id == req.institution_id).first()
    elif req.institution_slug:
        target_inst = db.query(Institution).filter(Institution.slug == req.institution_slug.strip().lower()).first()

    # Temporarily elevate DB RLS context for pre-auth enrollment lookup & cross-institution membership discovery
    if target_inst:
        set_tenant_context(db, target_inst.id, local=False)
    else:
        set_tenant_context(db, None, is_platform_admin=True, local=False)

    # Match global email first (case-insensitive normalization)
    user = db.query(User).filter(User.email == query_str.lower()).first()
    if not user:
        user = db.query(User).filter(User.email == query_str).first()
    if not user:
        stu_q = db.query(Student).filter(Student.enrollment_no == query_str)
        if target_inst:
            stu_q = stu_q.filter(Student.institution_id == target_inst.id)
        matches = stu_q.all()
        if len(matches) == 1:
            user = matches[0].user
        elif len(matches) > 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Enrollment number matches multiple institutions. Please log in with your email address.",
            )

    is_valid, needs_rehash = verify_and_check_rehash(req.password, user.password_hash) if user else (False, False)
    if not user or not is_valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials. Please check your username/password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )

    if needs_rehash:
        user.password_hash = hash_password(req.password)
        db.commit()

    memberships = _get_user_active_memberships(db, user.id)

    # Explicit institution selection in login request
    if target_inst is not None:
        if target_inst.status != InstitutionStatus.ACTIVE.value:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Institution is {target_inst.status.lower()} and cannot be accessed.",
            )
        chosen_m = next((m for m in memberships if m.institution_id == target_inst.id), None)
        if not chosen_m:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have an active membership in the requested institution.",
            )
        return _issue_session_tokens(db, user, target_inst, chosen_m.role, response, request, memberships)

    # Platform admin with no institution memberships enters platform mode directly
    if user.is_platform_admin and not memberships:
        return _issue_session_tokens(db, user, None, "PLATFORM_ADMIN", response, request, memberships)

    if not memberships:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No active institution membership found. Your institution may be pending approval or suspended.",
        )

    # Single active membership -> direct login
    if len(memberships) == 1:
        m = memberships[0]
        return _issue_session_tokens(db, user, m.institution, m.role, response, request, memberships)

    # Multiple active memberships -> require explicit selection
    memberships_payload = _serialize_memberships(memberships)
    user_payload = _build_user_response(db, user, None, None, memberships)
    clear_tenant_context(db)
    select_token = create_access_token(
        {
            "sub": str(user.id),
            "scope": "select_institution",
            "is_platform_admin": bool(user.is_platform_admin),
        },
        expires_delta=datetime.timedelta(minutes=10),
    )
    return {
        "access_token": select_token,
        "refresh_token": None,
        "token_type": "bearer",
        "requires_institution_selection": True,
        "active_institution": None,
        "active_role": None,
        "memberships": memberships_payload,
        "user": user_payload,
    }


@router.post("/select-institution", response_model=TokenResponse)
def select_institution(
    req: SelectInstitutionRequest,
    response: Response,
    request: Request,
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
):
    user, payload = user_and_payload

    institution = db.query(Institution).filter(Institution.id == req.institution_id).first()
    if not institution:
        raise HTTPException(status_code=404, detail="Institution not found")
    if institution.status != InstitutionStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Institution is {institution.status.lower()} and cannot be selected.",
        )

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    memberships = _get_user_active_memberships(db, user.id)
    chosen_m = next((m for m in memberships if m.institution_id == institution.id), None)
    if not chosen_m:
        clear_tenant_context(db)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not belong to the requested institution.",
        )

    memberships_payload = _serialize_memberships(memberships)
    chosen_role = chosen_m.role

    # Revoke prior session jti when switching institutions
    old_jti = payload.get("jti")
    if old_jti:
        old_sess = db.query(UserSession).filter(UserSession.jti == old_jti, UserSession.revoked_at.is_(None)).first()
        if old_sess:
            old_sess.revoked_at = utc_now()
            db.commit()

    return _issue_session_tokens(db, user, institution, chosen_role, response, request, memberships_payload)


@router.post("/refresh", response_model=TokenResponse)
def refresh_access_token(
    req: RefreshTokenRequest,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    raw_refresh = req.refresh_token or request.cookies.get("smartattend_refresh")
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required")

    r_hash = hash_token(raw_refresh)
    sess = db.query(UserSession).filter(UserSession.refresh_token_hash == r_hash).first()
    if not sess or sess.revoked_at is not None or sess.expires_at <= utc_now():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired refresh token")

    user = db.query(User).filter(User.id == sess.user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is inactive")

    # Revoke rotated session record
    sess.revoked_at = utc_now()
    db.commit()

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    memberships = _get_user_active_memberships(db, user.id)
    memberships_payload = _serialize_memberships(memberships)
    if sess.institution_id is not None:
        chosen_m = next((m for m in memberships if m.institution_id == sess.institution_id), None)
        if not chosen_m:
            clear_tenant_context(db)
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Institution membership no longer active")
        return _issue_session_tokens(
            db, user, chosen_m.institution, chosen_m.role, response, request, memberships_payload
        )

    if user.is_platform_admin:
        return _issue_session_tokens(db, user, None, "PLATFORM_ADMIN", response, request, memberships_payload)

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No valid session scope")


@router.get("/me", response_model=UserResponse)
def get_me(
    request: Request,
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
):
    user, payload = user_and_payload
    if payload.get("scope") == "select_institution":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Institution selection required")

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    memberships = _get_user_active_memberships(db, user.id)
    memberships_payload = _serialize_memberships(memberships)
    inst_id = payload.get("institution_id")
    active_inst = None
    active_role = "PLATFORM_ADMIN" if user.is_platform_admin and inst_id is None else None

    if inst_id is not None:
        m = next((m for m in memberships if m.institution_id == int(inst_id)), None)
        if not m:
            clear_tenant_context(db)
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Membership is inactive or suspended")
        active_inst = m.institution
        active_role = m.role
    elif len(memberships) == 1 and not user.is_platform_admin:
        active_inst = memberships[0].institution
        active_role = memberships[0].role

    set_tenant_context(
        db,
        active_inst.id if active_inst else None,
        is_platform_admin=(active_inst is None and bool(user.is_platform_admin)),
        local=False,
    )
    return _build_user_response(db, user, active_inst, active_role, memberships_payload)


@router.get("/memberships", response_model=List[MembershipSummary])
def list_my_memberships(
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
):
    user, _ = user_and_payload
    set_tenant_context(db, None, is_platform_admin=True, local=False)
    try:
        return _serialize_memberships(_get_user_active_memberships(db, user.id))
    finally:
        clear_tenant_context(db)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    token = extract_bearer_or_cookie_token(request)
    if token:
        payload = decode_access_token(token)
        if payload and payload.get("jti"):
            jti = payload["jti"]
            sess = db.query(UserSession).filter(UserSession.jti == jti).first()
            if sess:
                sess.revoked_at = utc_now()
                db.commit()
            elif payload.get("sub"):
                # Record explicit revocation marker even for tokens without prior UserSession row
                try:
                    uid = int(payload["sub"])
                    exp_ts = payload.get("exp")
                    exp_dt = datetime.datetime.fromtimestamp(exp_ts, tz=datetime.timezone.utc).replace(tzinfo=None) if exp_ts else utc_now() + datetime.timedelta(hours=1)
                    revoked_marker = UserSession(
                        user_id=uid,
                        institution_id=payload.get("institution_id"),
                        jti=jti,
                        revoked_at=utc_now(),
                        expires_at=exp_dt,
                    )
                    db.add(revoked_marker)
                    db.commit()
                except Exception:
                    db.rollback()

    response.delete_cookie("smartattend_session", samesite=settings.COOKIE_SAMESITE, secure=settings.COOKIE_SECURE)
    response.delete_cookie("smartattend_refresh", samesite=settings.COOKIE_SAMESITE, secure=settings.COOKIE_SECURE)
    return {"message": "Successfully logged out"}


@router.post("/change-password", response_model=TokenResponse)
def change_password(
    req: ChangePasswordRequest,
    response: Response,
    request: Request,
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
):
    """
    Changes the authenticated user's password, clears the mandatory first-login flag,
    revokes all prior sessions, and returns a fresh session token.
    Never logs plaintext passwords.
    """
    user, payload = user_and_payload

    is_valid, _ = verify_and_check_rehash(req.current_password, user.password_hash)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    if req.current_password == req.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current/temporary password.",
        )

    policy_err = validate_password_policy(req.new_password)
    if policy_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=policy_err)

    now = utc_now()
    user.password_hash = hash_password(req.new_password)
    user.must_change_password = False
    user.password_changed_at = now

    # Revoke all existing sessions for this user to invalidate stale temporary-password logins
    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.revoked_at.is_(None),
    ).update({UserSession.revoked_at: now}, synchronize_session=False)

    inst_id_raw = payload.get("institution_id")
    inst_id_val = int(inst_id_raw) if inst_id_raw is not None else None
    # Establish RLS context before inserting AuditLog (audit_logs enforces FORCE ROW LEVEL SECURITY)
    set_tenant_context(db, inst_id_val, is_platform_admin=(inst_id_val is None), local=False)
    db.add(AuditLog(
        institution_id=inst_id_val,
        user_id=user.id,
        action="PASSWORD_CHANGED",
        entity="User",
        entity_id=str(user.id),
        details="User updated account password and cleared mandatory change flag.",
        ip_address=request.client.host if request.client else None,
    ))
    db.commit()
    db.refresh(user)

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    memberships = _get_user_active_memberships(db, user.id)
    memberships_payload = _serialize_memberships(memberships)

    active_inst = None
    active_role = "PLATFORM_ADMIN" if user.is_platform_admin else None
    if inst_id_raw is not None:
        m = next((m for m in memberships if m.institution_id == int(inst_id_raw)), None)
        if m:
            active_inst = m.institution
            active_role = m.role
    elif memberships:
        active_inst = memberships[0].institution
        active_role = memberships[0].role

    if not active_role:
        raise HTTPException(status_code=403, detail="No active role available for session reissue.")

    return _issue_session_tokens(db, user, active_inst, active_role, response, request, memberships_payload)


@router.post("/forgot-password")
def forgot_password(
    req: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Initiates a password reset flow without revealing whether the account exists
    (prevents account enumeration). Stores only SHA-256 hash of single-use token.
    """
    clean_email = req.email.strip().lower()
    client_ip = request.client.host if request.client else "unknown"

    allowed, retry_after = auth_rate_limiter.is_allowed(
        f"forgot_ip:{client_ip}",
        20,
        300.0,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many password reset requests. Retry after {retry_after} seconds.",
        )

    user = db.query(User).filter(User.email == clean_email, User.is_active == True).first()
    if user:
        now = utc_now()
        # Invalidate any prior unused reset tokens for this user
        db.query(PasswordResetToken).filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        ).update({PasswordResetToken.used_at: now}, synchronize_session=False)

        raw_token = generate_password_reset_token()
        db.add(PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + datetime.timedelta(hours=1),
            ip_address=client_ip,
        ))
        set_tenant_context(db, None, is_platform_admin=True, local=False)
        try:
            db.add(AuditLog(
                institution_id=None,
                user_id=user.id,
                action="PASSWORD_RESET_REQUESTED",
                entity="User",
                entity_id=str(user.id),
                details="Password reset token generated (delivery via configured mail provider or admin reset).",
                ip_address=client_ip,
            ))
            db.commit()
        finally:
            clear_tenant_context(db)

    # Always return generic message to prevent account enumeration
    return {
        "message": (
            "If an active account exists for that email address, a password reset link has been prepared. "
            "If your institution has not enabled outbound email, ask your Institution Administrator to issue a temporary password reset."
        )
    }


@router.post("/reset-password")
def reset_password(
    req: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Completes password reset using a valid, unexpired, single-use hashed token."""
    policy_err = validate_password_policy(req.new_password)
    if policy_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=policy_err)

    tok_hash = hash_token(req.token.strip())
    rec = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == tok_hash).first()
    now = utc_now()
    if not rec or rec.used_at is not None or rec.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user = db.query(User).filter(User.id == rec.user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account not found or inactive.")

    user.password_hash = hash_password(req.new_password)
    user.must_change_password = False
    user.password_changed_at = now
    rec.used_at = now

    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.revoked_at.is_(None),
    ).update({UserSession.revoked_at: now}, synchronize_session=False)

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    try:
        db.add(AuditLog(
            institution_id=None,
            user_id=user.id,
            action="PASSWORD_RESET_COMPLETED",
            entity="User",
            entity_id=str(user.id),
            details="User reset password via single-use reset token.",
            ip_address=request.client.host if request.client else None,
        ))
        db.commit()
    finally:
        clear_tenant_context(db)
    return {"message": "Password updated successfully. You may now sign in with your new password."}
