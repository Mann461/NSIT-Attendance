from typing import Optional
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.database import get_db, set_tenant_context, clear_tenant_context, utc_now
from app.auth.security import decode_access_token
from app.models.schema import (
    User, UserSession, Institution, InstitutionStatus,
    InstitutionMembership, MembershipRole, MembershipStatus,
)


def extract_bearer_or_cookie_token(request: Request) -> Optional[str]:
    """
    Extracts JWT strictly from Authorization Bearer header or HttpOnly session cookie.
    Never accepts JWTs via URL query parameters to prevent log/history leakage.
    """
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return auth_header.split(" ", 1)[1].strip()
    return request.cookies.get("smartattend_session")


def get_current_user_payload(request: Request, db: Session = Depends(get_db)) -> tuple[User, dict]:
    token = extract_bearer_or_cookie_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token",
        )

    # Check session revocation if jti is tracked in user_sessions
    jti = payload.get("jti")
    if jti:
        sess_row = db.query(UserSession).filter(UserSession.jti == jti).first()
        if sess_row and sess_row.revoked_at is not None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been revoked. Please log in again.",
            )

    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session subject",
        )

    user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or inactive",
        )

    request.state.jwt_payload = payload
    return user, payload


def _enforce_password_changed(user: User) -> None:
    if getattr(user, "must_change_password", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="PASSWORD_CHANGE_REQUIRED: You must change your temporary password before accessing this resource.",
        )


def get_current_user(
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
) -> User:
    user, payload = user_and_payload
    if payload.get("scope") == "select_institution":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institution selection required before accessing resources",
        )
    _enforce_password_changed(user)
    return user


def require_platform_admin(
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
) -> User:
    user, payload = user_and_payload
    if payload.get("scope") == "select_institution":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Full authenticated session required",
        )
    _enforce_password_changed(user)
    if not getattr(user, "is_platform_admin", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform administrator privileges required",
        )
    set_tenant_context(db, None, is_platform_admin=True, local=False)
    return user


def get_active_institution(
    request: Request,
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
) -> Institution:
    user, payload = user_and_payload
    if payload.get("scope") == "select_institution":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please select an active institution to continue",
        )
    _enforce_password_changed(user)

    token_inst_id = payload.get("institution_id")
    header_inst_id = request.headers.get("X-Institution-Id")

    if token_inst_id is not None:
        try:
            inst_id = int(token_inst_id)
        except (TypeError, ValueError):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid institution claim")

        # Never allow frontend header to override JWT institution_id
        if header_inst_id is not None:
            try:
                if int(header_inst_id) != inst_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Cross-institution header mismatch rejected",
                    )
            except ValueError:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid X-Institution-Id header")
    else:
        # Backward-compatible resolution ONLY when user has a single active membership
        # and no conflicting header was supplied.
        set_tenant_context(db, None, is_platform_admin=True, local=False)
        active_memberships = (
            db.query(InstitutionMembership)
            .join(Institution, Institution.id == InstitutionMembership.institution_id)
            .filter(
                InstitutionMembership.user_id == user.id,
                InstitutionMembership.status == MembershipStatus.ACTIVE.value,
                Institution.status == InstitutionStatus.ACTIVE.value,
            )
            .all()
        )
        if len(active_memberships) == 1:
            inst_id = active_memberships[0].institution_id
            if header_inst_id is not None:
                try:
                    if int(header_inst_id) != inst_id:
                        clear_tenant_context(db)
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Cross-institution access denied",
                        )
                except ValueError:
                    clear_tenant_context(db)
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid X-Institution-Id header")
        elif len(active_memberships) > 1:
            clear_tenant_context(db)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Active institution context required. Please select an institution.",
            )
        else:
            clear_tenant_context(db)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No active institution membership found for this account",
            )

    institution = db.query(Institution).filter(Institution.id == inst_id).first()
    if not institution:
        clear_tenant_context(db)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found")
    if institution.status != InstitutionStatus.ACTIVE.value:
        clear_tenant_context(db)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Institution is currently {institution.status.lower()}. Access denied.",
        )

    # Set tenant RLS context BEFORE querying RLS-protected institution_memberships
    set_tenant_context(db, institution.id, is_platform_admin=False, local=False)
    membership = db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == user.id,
        InstitutionMembership.institution_id == institution.id,
        InstitutionMembership.status == MembershipStatus.ACTIVE.value,
    ).first()
    if not membership:
        clear_tenant_context(db)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Active membership in this institution is required",
        )

    request.state.active_institution = institution
    request.state.active_membership = membership
    return institution


def get_current_membership(
    request: Request,
    institution: Institution = Depends(get_active_institution),
    user_and_payload: tuple[User, dict] = Depends(get_current_user_payload),
    db: Session = Depends(get_db),
) -> InstitutionMembership:
    membership = getattr(request.state, "active_membership", None)
    if membership is not None and membership.institution_id == institution.id:
        return membership

    user, _ = user_and_payload
    membership = db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == user.id,
        InstitutionMembership.institution_id == institution.id,
        InstitutionMembership.status == MembershipStatus.ACTIVE.value,
    ).first()
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Active institution membership required",
        )
    return membership


def require_institution_admin(
    membership: InstitutionMembership = Depends(get_current_membership),
) -> InstitutionMembership:
    if membership.role != MembershipRole.INSTITUTION_ADMIN.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institution administrator privileges required",
        )
    return membership


def require_faculty(
    membership: InstitutionMembership = Depends(get_current_membership),
) -> InstitutionMembership:
    if membership.role not in (MembershipRole.FACULTY.value, MembershipRole.INSTITUTION_ADMIN.value):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty or institution administrator privileges required",
        )
    return membership


def require_faculty_or_cr(
    membership: InstitutionMembership = Depends(get_current_membership),
) -> InstitutionMembership:
    if membership.role not in (
        MembershipRole.FACULTY.value,
        MembershipRole.INSTITUTION_ADMIN.value,
        MembershipRole.CLASS_CR.value,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty, Class CR, or institution administrator privileges required",
        )
    if membership.role == MembershipRole.CLASS_CR.value and not membership.cr_class_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Class CR account is not bound to an active class.",
        )
    return membership


def require_class_cr_or_admin(
    membership: InstitutionMembership = Depends(get_current_membership),
) -> InstitutionMembership:
    if membership.role not in (
        MembershipRole.INSTITUTION_ADMIN.value,
        MembershipRole.CLASS_CR.value,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institution administrator or Class CR privileges required",
        )
    if membership.role == MembershipRole.CLASS_CR.value and not membership.cr_class_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Class CR account is not bound to an active class.",
        )
    return membership


def get_cr_class_id(membership: InstitutionMembership) -> Optional[int]:
    """Returns the bound class_id when the caller is a Class CR, otherwise None."""
    if membership.role == MembershipRole.CLASS_CR.value:
        return membership.cr_class_id
    return None


def require_student(
    membership: InstitutionMembership = Depends(get_current_membership),
) -> InstitutionMembership:
    if membership.role != MembershipRole.STUDENT.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Student membership required",
        )
    return membership
