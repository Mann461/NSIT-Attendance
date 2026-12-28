import datetime
import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, set_tenant_context, utc_now
from app.auth.security import generate_temp_password, hash_password
from app.models.schema import (
    Institution, InstitutionStatus, InstitutionMembership, MembershipRole, MembershipStatus,
    InstitutionInvite, BulkImportJob, UserSession, PasswordResetToken,
    Class, Subject, TimetableEntry, Student, Faculty,
    Device, DeviceStatus, DeviceResetLog, DeviceReplacementRequest,
    AttendanceRecord, User, AuditLog,
)
from app.schemas.pydantic_models import (
    InstitutionRegisterRequest, InstitutionSettingsUpdateRequest,
    ClassCreateRequest, ClassCRAssignRequest, SubjectCreateRequest, TimetableCreateRequest,
    StudentUpdateRequest, FacultyUpdateRequest,
)
from app.auth.deps import (
    get_active_institution, get_current_membership,
    require_institution_admin, require_faculty_or_cr, require_class_cr_or_admin,
)
from app.services.onboarding_service import register_institution

router = APIRouter()


@router.post("/register")
def api_register_institution(
    req: InstitutionRegisterRequest,
    db: Session = Depends(get_db),
):
    return register_institution(
        db=db,
        name=req.name,
        official_email=req.official_email,
        contact_person=req.contact_person,
        phone=req.phone,
        institution_type=req.institution_type,
        website=req.website,
        slug=req.slug,
        admin_full_name=req.admin_full_name,
        admin_password=req.admin_password,
    )


@router.get("/public/{slug}")
def api_get_public_institution_branding(
    slug: str,
    db: Session = Depends(get_db),
):
    inst = db.query(Institution).filter(
        Institution.slug == slug.strip().lower(),
        Institution.status == InstitutionStatus.ACTIVE.value,
    ).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found or inactive.")
    set_tenant_context(db, inst.id, local=False)
    s = inst.settings
    return {
        "id": inst.id,
        "name": inst.name,
        "slug": inst.slug,
        "institution_type": inst.institution_type,
        "logo_url": inst.logo_url,
        "academic_year": s.academic_year if s else "2026-27",
        "primary_color": s.primary_color if s else "#2563eb",
        "accent_color": s.accent_color if s else "#4f46e5",
        "qr_rotation_seconds": s.qr_rotation_seconds if s else 15,
    }


@router.get("/current")
def api_get_current_institution(
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    s = institution.settings
    return {
        "id": institution.id,
        "name": institution.name,
        "slug": institution.slug,
        "official_email": institution.official_email,
        "email_domain": institution.email_domain,
        "institution_type": institution.institution_type,
        "website": institution.website,
        "contact_person": institution.contact_person,
        "contact_phone": institution.contact_phone,
        "logo_url": institution.logo_url,
        "status": institution.status,
        "active_role": membership.role,
        "settings": {
            "academic_year": s.academic_year if s else "2026-27",
            "timezone": s.timezone if s else "Asia/Kolkata",
            "primary_color": s.primary_color if s else "#2563eb",
            "accent_color": s.accent_color if s else "#4f46e5",
            "min_attendance_threshold": s.min_attendance_threshold if s else 75,
            "qr_rotation_seconds": s.qr_rotation_seconds if s else 15,
            "default_session_duration_minutes": s.default_session_duration_minutes if s else 5,
            "require_presence_code": s.require_presence_code if s else True,
            "allow_faculty_device_reset": s.allow_faculty_device_reset if s else True,
        },
    }


@router.patch("/current/settings")
def api_update_institution_settings(
    req: InstitutionSettingsUpdateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    s = institution.settings
    if not s:
        raise HTTPException(status_code=404, detail="Institution settings not initialized.")

    for field in (
        "academic_year", "timezone",
        "min_attendance_threshold", "default_session_duration_minutes",
        "require_presence_code", "allow_faculty_device_reset",
    ):
        val = getattr(req, field)
        if val is not None:
            setattr(s, field, val)

    hex_re = re.compile(r"^#[0-9A-Fa-f]{6}$")
    for color_field in ("primary_color", "accent_color"):
        val = getattr(req, color_field)
        if val is not None:
            cleaned = val.strip()
            if not hex_re.match(cleaned):
                raise HTTPException(status_code=400, detail=f"{color_field} must be a valid 6-digit hex color (e.g. #4F46E5).")
            setattr(s, color_field, cleaned)

    if req.logo_url is not None:
        cleaned_url = req.logo_url.strip()
        if cleaned_url and not (
            cleaned_url.startswith("https://")
            or cleaned_url.startswith("http://")
            or cleaned_url.startswith("/")
        ):
            raise HTTPException(status_code=400, detail="logo_url must start with https://, http://, or /.")
        institution.logo_url = cleaned_url or None

    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="INSTITUTION_SETTINGS_UPDATED",
        entity="InstitutionSettings",
        entity_id=str(institution.id),
        details="Updated institution branding/academic settings",
    ))
    db.commit()
    return {"message": "Institution settings updated successfully."}


@router.get("/current/classes")
def api_list_classes(
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    q = db.query(Class).filter(Class.institution_id == institution.id)
    if membership.role == MembershipRole.CLASS_CR.value:
        q = q.filter(Class.id == membership.cr_class_id)
    rows = q.order_by(Class.id.asc()).all()
    stu_counts = dict(
        db.query(Student.class_id, func.count(Student.id))
        .filter(Student.institution_id == institution.id)
        .group_by(Student.class_id)
        .all()
    )
    tt_counts = dict(
        db.query(TimetableEntry.class_id, func.count(TimetableEntry.id))
        .filter(TimetableEntry.institution_id == institution.id)
        .group_by(TimetableEntry.class_id)
        .all()
    )
    cr_memberships = (
        db.query(InstitutionMembership)
        .options(joinedload(InstitutionMembership.user))
        .filter(
            InstitutionMembership.institution_id == institution.id,
            InstitutionMembership.role == MembershipRole.CLASS_CR.value,
            InstitutionMembership.cr_class_id.isnot(None),
        )
        .all()
    )
    cr_by_class = {m.cr_class_id: m for m in cr_memberships}
    return [
        {
            "id": c.id,
            "name": c.name,
            "code": c.code,
            "department": c.department,
            "semester": c.semester,
            "room_no": c.room_no,
            "academic_year": c.academic_year,
            "term_start": c.term_start.isoformat(),
            "term_end": c.term_end.isoformat(),
            "student_count": stu_counts.get(c.id, 0),
            "timetable_count": tt_counts.get(c.id, 0),
            "cr_membership_id": cr_by_class[c.id].id if c.id in cr_by_class else None,
            "cr_user_id": cr_by_class[c.id].user_id if c.id in cr_by_class else None,
            "cr_name": cr_by_class[c.id].user.full_name if c.id in cr_by_class and cr_by_class[c.id].user else None,
            "cr_email": cr_by_class[c.id].user.email if c.id in cr_by_class and cr_by_class[c.id].user else None,
            "cr_must_change_password": (
                bool(getattr(cr_by_class[c.id].user, "must_change_password", False))
                if c.id in cr_by_class and cr_by_class[c.id].user
                else False
            ),
        }
        for c in rows
    ]


@router.post("/current/classes")
def api_create_class(
    req: ClassCreateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    existing = db.query(Class).filter(
        Class.institution_id == institution.id,
        Class.code == req.code.strip(),
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Class code '{req.code}' already exists in this institution.")
    cls = Class(
        institution_id=institution.id,
        name=req.name.strip(),
        code=req.code.strip(),
        department=req.department.strip() if req.department else None,
        semester=req.semester.strip(),
        room_no=req.room_no.strip(),
        academic_year=req.academic_year.strip(),
        term_start=req.term_start,
        term_end=req.term_end,
    )
    db.add(cls)
    db.commit()
    db.refresh(cls)
    return {"id": cls.id, "code": cls.code, "name": cls.name}


@router.delete("/current/classes/{class_id}")
def api_delete_class(
    class_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    cls = db.query(Class).filter(
        Class.id == class_id,
        Class.institution_id == institution.id,
    ).first()
    if not cls:
        raise HTTPException(status_code=404, detail="Class not found in this institution.")

    stu_cnt = db.query(func.count(Student.id)).filter(
        Student.institution_id == institution.id,
        Student.class_id == cls.id,
    ).scalar() or 0
    tt_cnt = db.query(func.count(TimetableEntry.id)).filter(
        TimetableEntry.institution_id == institution.id,
        TimetableEntry.class_id == cls.id,
    ).scalar() or 0
    if stu_cnt > 0 or tt_cnt > 0:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Cannot remove class '{cls.name}' ({cls.code}) while it has "
                f"{stu_cnt} enrolled student(s) and {tt_cnt} timetable slot(s)."
            ),
        )

    cls_name = cls.name
    cls_code = cls.code
    cr_memberships = db.query(InstitutionMembership).filter(
        InstitutionMembership.institution_id == institution.id,
        InstitutionMembership.role == MembershipRole.CLASS_CR.value,
        InstitutionMembership.cr_class_id == class_id,
    ).all()
    cr_user_ids = [m.user_id for m in cr_memberships]
    for m in cr_memberships:
        db.delete(m)
    db.delete(cls)
    db.flush()
    for uid in cr_user_ids:
        _cleanup_orphaned_user(db, uid, membership.user_id)
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="CLASS_DELETED",
        entity="Class",
        entity_id=str(class_id),
        details=f"Removed unused class '{cls_name}' ({cls_code}).",
    ))
    db.commit()
    return {
        "deleted": True,
        "id": class_id,
        "message": f"Removed class '{cls_name}' ({cls_code}).",
    }


@router.post("/current/classes/{class_id}/cr")
def api_assign_class_cr(
    class_id: int,
    req: ClassCRAssignRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    """Creates and assigns a dedicated Class CR account scoped strictly to `class_id`."""
    cls = db.query(Class).filter(
        Class.id == class_id,
        Class.institution_id == institution.id,
    ).first()
    if not cls:
        raise HTTPException(status_code=404, detail="Class not found in this institution.")

    existing_cr = db.query(InstitutionMembership).filter(
        InstitutionMembership.institution_id == institution.id,
        InstitutionMembership.role == MembershipRole.CLASS_CR.value,
        InstitutionMembership.cr_class_id == class_id,
    ).first()
    if existing_cr:
        raise HTTPException(
            status_code=409,
            detail=f"Class '{cls.name}' ({cls.code}) already has a CR account assigned. Remove it first to reassign.",
        )

    clean_email = req.email.strip().lower()
    clean_name = req.full_name.strip()

    existing_user = db.query(User).filter(User.email == clean_email).first()
    if existing_user:
        existing_m = db.query(InstitutionMembership).filter(
            InstitutionMembership.user_id == existing_user.id,
            InstitutionMembership.institution_id == institution.id,
        ).first()
        if existing_m:
            raise HTTPException(
                status_code=409,
                detail=f"Email {clean_email} already holds a {existing_m.role} membership in this institution.",
            )

    temp_password: Optional[str] = None
    is_new_user = existing_user is None
    if is_new_user:
        temp_password = generate_temp_password(14)
        user = User(
            email=clean_email,
            password_hash=hash_password(temp_password),
            full_name=clean_name,
            role=MembershipRole.CLASS_CR.value,
            email_verified=True,
            is_active=True,
            must_change_password=True,
        )
        db.add(user)
        db.flush()
    else:
        user = existing_user

    has_any = db.query(InstitutionMembership).filter(InstitutionMembership.user_id == user.id).count() > 0
    cr_m = InstitutionMembership(
        user_id=user.id,
        institution_id=institution.id,
        role=MembershipRole.CLASS_CR.value,
        status=MembershipStatus.ACTIVE.value,
        is_default=not has_any,
        cr_class_id=cls.id,
        invited_by_user_id=membership.user_id,
    )
    db.add(cr_m)
    db.flush()
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="CLASS_CR_ASSIGNED",
        entity="InstitutionMembership",
        entity_id=str(cr_m.id),
        details=f"Assigned Class CR {clean_email} to '{cls.name}' ({cls.code}).",
    ))
    db.commit()
    return {
        "membership_id": cr_m.id,
        "user_id": user.id,
        "class_id": cls.id,
        "class_name": cls.name,
        "class_code": cls.code,
        "email": clean_email,
        "full_name": user.full_name,
        "role": MembershipRole.CLASS_CR.value,
        "is_new_account": is_new_user,
        "must_change_password": bool(user.must_change_password),
        "temporary_password": temp_password,
    }


@router.delete("/current/classes/{class_id}/cr")
def api_remove_class_cr(
    class_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    cr_m = db.query(InstitutionMembership).options(
        joinedload(InstitutionMembership.user)
    ).filter(
        InstitutionMembership.institution_id == institution.id,
        InstitutionMembership.role == MembershipRole.CLASS_CR.value,
        InstitutionMembership.cr_class_id == class_id,
    ).first()
    if not cr_m:
        raise HTTPException(status_code=404, detail="No Class CR assigned to this class.")

    target_uid = cr_m.user_id
    target_email = cr_m.user.email if cr_m.user else str(target_uid)
    db.query(UserSession).filter(
        UserSession.user_id == target_uid,
        UserSession.institution_id == institution.id,
    ).update({UserSession.revoked_at: utc_now()}, synchronize_session=False)
    db.delete(cr_m)
    db.flush()
    _cleanup_orphaned_user(db, target_uid, membership.user_id)
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="CLASS_CR_REMOVED",
        entity="Class",
        entity_id=str(class_id),
        details=f"Removed Class CR {target_email} from class_id={class_id}.",
    ))
    db.commit()
    return {"deleted": True, "class_id": class_id, "message": f"Removed Class CR '{target_email}'."}


@router.get("/current/subjects")
def api_list_subjects(
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    rows = db.query(Subject).filter(Subject.institution_id == institution.id).order_by(Subject.id.asc()).all()
    return [
        {
            "id": s.id,
            "code": s.code,
            "name": s.name,
            "credits": s.credits,
            "subject_type": s.subject_type,
        }
        for s in rows
    ]


@router.post("/current/subjects")
def api_create_subject(
    req: SubjectCreateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    existing = db.query(Subject).filter(
        Subject.institution_id == institution.id,
        Subject.code == req.code.strip(),
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Subject code '{req.code}' already exists in this institution.")
    sub = Subject(
        institution_id=institution.id,
        code=req.code.strip(),
        name=req.name.strip(),
        credits=req.credits,
        subject_type=req.subject_type.strip().upper(),
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return {"id": sub.id, "code": sub.code, "name": sub.name}


@router.get("/current/faculty")
def api_list_faculty(
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    q = (
        db.query(Faculty)
        .options(joinedload(Faculty.user))
        .join(User, Faculty.user_id == User.id)
        .filter(Faculty.institution_id == institution.id)
    )
    if search and search.strip():
        like = f"%{search.strip()}%"
        q = q.filter(
            or_(
                User.full_name.ilike(like),
                User.email.ilike(like),
                Faculty.employee_code.ilike(like),
                Faculty.department.ilike(like),
            )
        )
    rows = q.order_by(Faculty.id.asc()).all()
    memberships = {
        m.user_id: m
        for m in db.query(InstitutionMembership).filter(
            InstitutionMembership.institution_id == institution.id,
        ).all()
    }
    return [
        {
            "id": f.id,
            "user_id": f.user_id,
            "membership_id": memberships[f.user_id].id if f.user_id in memberships else None,
            "membership_status": memberships[f.user_id].status if f.user_id in memberships else "ACTIVE",
            "full_name": f.user.full_name,
            "email": f.user.email,
            "is_active": bool(f.user.is_active),
            "must_change_password": bool(getattr(f.user, "must_change_password", False)),
            "employee_code": f.employee_code,
            "department": f.department,
            "abbreviation": f.abbreviation,
        }
        for f in rows
    ]


@router.patch("/current/faculty/{faculty_id}")
def api_update_faculty(
    faculty_id: int,
    req: FacultyUpdateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    fac = db.query(Faculty).options(joinedload(Faculty.user)).filter(
        Faculty.id == faculty_id,
        Faculty.institution_id == institution.id,
    ).first()
    if not fac:
        raise HTTPException(status_code=404, detail="Faculty profile not found.")
    if req.employee_code and req.employee_code.strip() != fac.employee_code:
        dup = db.query(Faculty).filter(
            Faculty.institution_id == institution.id,
            Faculty.employee_code == req.employee_code.strip(),
            Faculty.id != fac.id,
        ).first()
        if dup:
            raise HTTPException(status_code=409, detail="Employee code already exists in this institution.")
        fac.employee_code = req.employee_code.strip()
    if req.full_name is not None:
        fac.user.full_name = req.full_name.strip()
    if req.department is not None:
        fac.department = req.department.strip()
    if req.abbreviation is not None:
        fac.abbreviation = req.abbreviation.strip() or None
    if req.is_active is not None:
        fac.user.is_active = bool(req.is_active)
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="FACULTY_UPDATED",
        entity="Faculty",
        entity_id=str(fac.id),
        details=f"Updated faculty profile {fac.employee_code}",
    ))
    db.commit()
    return {"id": fac.id, "message": "Faculty profile updated."}


def _cleanup_orphaned_user(db: Session, user_id: int, actor_user_id: int) -> None:
    """Deletes a global User only if they have no remaining memberships or profiles."""
    if user_id == actor_user_id:
        return
    u = db.query(User).filter(User.id == user_id).first()
    if not u or u.is_platform_admin:
        return
    rem_m = db.query(func.count(InstitutionMembership.id)).filter(InstitutionMembership.user_id == user_id).scalar() or 0
    rem_s = db.query(func.count(Student.id)).filter(Student.user_id == user_id).scalar() or 0
    rem_f = db.query(func.count(Faculty.id)).filter(Faculty.user_id == user_id).scalar() or 0
    if rem_m > 0 or rem_s > 0 or rem_f > 0:
        return
    db.query(BulkImportJob).filter(BulkImportJob.uploaded_by_user_id == user_id).update(
        {BulkImportJob.uploaded_by_user_id: actor_user_id}, synchronize_session=False
    )
    db.query(DeviceResetLog).filter(DeviceResetLog.faculty_user_id == user_id).update(
        {DeviceResetLog.faculty_user_id: actor_user_id}, synchronize_session=False
    )
    db.query(InstitutionMembership).filter(InstitutionMembership.invited_by_user_id == user_id).update(
        {InstitutionMembership.invited_by_user_id: None}, synchronize_session=False
    )
    db.query(InstitutionInvite).filter(InstitutionInvite.invited_by_user_id == user_id).update(
        {InstitutionInvite.invited_by_user_id: None}, synchronize_session=False
    )
    db.query(InstitutionInvite).filter(InstitutionInvite.accepted_by_user_id == user_id).update(
        {InstitutionInvite.accepted_by_user_id: None}, synchronize_session=False
    )
    db.query(InstitutionInvite).filter(InstitutionInvite.revoked_by_user_id == user_id).update(
        {InstitutionInvite.revoked_by_user_id: None}, synchronize_session=False
    )
    db.query(Device).filter(Device.revoked_by_user_id == user_id).update(
        {Device.revoked_by_user_id: None}, synchronize_session=False
    )
    db.query(DeviceReplacementRequest).filter(DeviceReplacementRequest.reviewed_by_user_id == user_id).update(
        {DeviceReplacementRequest.reviewed_by_user_id: None}, synchronize_session=False
    )
    db.query(AuditLog).filter(AuditLog.user_id == user_id).update(
        {AuditLog.user_id: None}, synchronize_session=False
    )
    db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user_id).delete(synchronize_session=False)
    db.query(UserSession).filter(UserSession.user_id == user_id).delete(synchronize_session=False)
    db.delete(u)


@router.delete("/current/faculty/{faculty_id}")
def api_delete_faculty(
    faculty_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    fac = db.query(Faculty).options(joinedload(Faculty.user)).filter(
        Faculty.id == faculty_id,
        Faculty.institution_id == institution.id,
    ).first()
    if not fac:
        raise HTTPException(status_code=404, detail="Faculty profile not found.")
    if fac.user_id == membership.user_id:
        raise HTTPException(status_code=400, detail="You cannot remove your own active account.")

    tt_cnt = db.query(func.count(TimetableEntry.id)).filter(
        TimetableEntry.institution_id == institution.id,
        TimetableEntry.faculty_id == fac.id,
    ).scalar() or 0
    if tt_cnt > 0:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Cannot remove faculty '{fac.user.full_name}' ({fac.employee_code}) while assigned to "
                f"{tt_cnt} timetable slot(s)."
            ),
        )

    target_user_id = fac.user_id
    fac_name = fac.user.full_name
    fac_code = fac.employee_code

    db.query(UserSession).filter(
        UserSession.user_id == target_user_id,
        UserSession.institution_id == institution.id,
    ).update({UserSession.revoked_at: utc_now()}, synchronize_session=False)

    db.delete(fac)
    db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == target_user_id,
        InstitutionMembership.institution_id == institution.id,
    ).delete(synchronize_session=False)
    db.flush()

    _cleanup_orphaned_user(db, target_user_id, membership.user_id)

    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="FACULTY_REMOVED",
        entity="Faculty",
        entity_id=str(faculty_id),
        details=f"Removed faculty '{fac_name}' ({fac_code}) from institution.",
    ))
    db.commit()
    return {"deleted": True, "id": faculty_id, "message": f"Removed faculty '{fac_name}'."}


@router.get("/current/students")
def api_list_students(
    class_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    q = (
        db.query(Student)
        .options(joinedload(Student.user))
        .join(User, Student.user_id == User.id)
        .filter(Student.institution_id == institution.id)
    )
    if membership.role == MembershipRole.CLASS_CR.value:
        if class_id is not None and class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only view students in their assigned class.")
        q = q.filter(Student.class_id == membership.cr_class_id)
    elif class_id is not None:
        q = q.filter(Student.class_id == class_id)
    if search and search.strip():
        like = f"%{search.strip()}%"
        q = q.filter(
            or_(
                User.full_name.ilike(like),
                User.email.ilike(like),
                Student.enrollment_no.ilike(like),
                Student.roll_no.ilike(like),
            )
        )
    total = q.count()
    rows = q.order_by(Student.roll_no.asc()).offset(offset).limit(limit).all()

    student_ids = [s.id for s in rows]
    active_devs = {}
    if student_ids:
        for d in db.query(Device).filter(
            Device.institution_id == institution.id,
            Device.student_id.in_(student_ids),
            Device.status == DeviceStatus.ACTIVE.value,
        ).all():
            active_devs[d.student_id] = d

    memberships = {
        m.user_id: m
        for m in db.query(InstitutionMembership).filter(
            InstitutionMembership.institution_id == institution.id,
        ).all()
    }
    classes_map = {
        c.id: c.name
        for c in db.query(Class).filter(Class.institution_id == institution.id).all()
    }

    return {
        "total": total,
        "items": [
            {
                "id": s.id,
                "user_id": s.user_id,
                "membership_id": memberships[s.user_id].id if s.user_id in memberships else None,
                "membership_status": memberships[s.user_id].status if s.user_id in memberships else "ACTIVE",
                "full_name": s.user.full_name,
                "email": s.user.email,
                "is_active": bool(s.user.is_active),
                "must_change_password": bool(getattr(s.user, "must_change_password", False)),
                "enrollment_no": s.enrollment_no,
                "roll_no": s.roll_no,
                "class_id": s.class_id,
                "class_name": classes_map.get(s.class_id, ""),
                "semester": s.semester,
                "branch": s.branch,
                "device_status": "BOUND" if s.id in active_devs else "UNBOUND",
            }
            for s in rows
        ],
    }


@router.patch("/current/students/{student_id}")
def api_update_student(
    student_id: int,
    req: StudentUpdateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    stu = db.query(Student).options(joinedload(Student.user)).filter(
        Student.id == student_id,
        Student.institution_id == institution.id,
    ).first()
    if not stu:
        raise HTTPException(status_code=404, detail="Student not found.")
    if membership.role == MembershipRole.CLASS_CR.value:
        if stu.class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only edit students in their assigned class.")
        if req.class_id is not None and req.class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR cannot transfer students to another class.")
    if req.enrollment_no and req.enrollment_no.strip() != stu.enrollment_no:
        dup = db.query(Student).filter(
            Student.institution_id == institution.id,
            Student.enrollment_no == req.enrollment_no.strip(),
            Student.id != stu.id,
        ).first()
        if dup:
            raise HTTPException(status_code=409, detail="Enrollment number already exists in this institution.")
        stu.enrollment_no = req.enrollment_no.strip()
    if req.class_id is not None:
        cls = db.query(Class).filter(Class.id == req.class_id, Class.institution_id == institution.id).first()
        if not cls:
            raise HTTPException(status_code=404, detail="Class not found in this institution.")
        stu.class_id = cls.id
    if req.full_name is not None:
        stu.user.full_name = req.full_name.strip()
    if req.roll_no is not None:
        stu.roll_no = req.roll_no.strip()
    if req.semester is not None:
        stu.semester = req.semester.strip()
    if req.branch is not None:
        stu.branch = req.branch.strip()
    if req.is_active is not None:
        stu.user.is_active = bool(req.is_active)
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="STUDENT_UPDATED",
        entity="Student",
        entity_id=str(stu.id),
        details=f"Updated student profile {stu.enrollment_no}",
    ))
    db.commit()
    return {"id": stu.id, "message": "Student profile updated."}


@router.delete("/current/students/{student_id}")
def api_delete_student(
    student_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    stu = db.query(Student).options(joinedload(Student.user)).filter(
        Student.id == student_id,
        Student.institution_id == institution.id,
    ).first()
    if not stu:
        raise HTTPException(status_code=404, detail="Student not found.")
    if membership.role == MembershipRole.CLASS_CR.value and stu.class_id != membership.cr_class_id:
        raise HTTPException(status_code=403, detail="Class CR can only remove students from their assigned class.")

    target_user_id = stu.user_id
    stu_name = stu.user.full_name
    stu_enroll = stu.enrollment_no

    db.query(UserSession).filter(
        UserSession.user_id == target_user_id,
        UserSession.institution_id == institution.id,
    ).update({UserSession.revoked_at: utc_now()}, synchronize_session=False)

    db.query(AttendanceRecord).filter(
        AttendanceRecord.institution_id == institution.id,
        AttendanceRecord.student_id == stu.id,
    ).delete(synchronize_session=False)
    db.query(DeviceReplacementRequest).filter(
        DeviceReplacementRequest.institution_id == institution.id,
        DeviceReplacementRequest.student_id == stu.id,
    ).delete(synchronize_session=False)
    db.query(DeviceResetLog).filter(
        DeviceResetLog.institution_id == institution.id,
        DeviceResetLog.student_id == stu.id,
    ).delete(synchronize_session=False)
    db.query(Device).filter(
        Device.institution_id == institution.id,
        Device.student_id == stu.id,
    ).delete(synchronize_session=False)

    db.delete(stu)
    db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == target_user_id,
        InstitutionMembership.institution_id == institution.id,
    ).delete(synchronize_session=False)
    db.flush()

    _cleanup_orphaned_user(db, target_user_id, membership.user_id)

    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="STUDENT_REMOVED",
        entity="Student",
        entity_id=str(student_id),
        details=f"Removed student '{stu_name}' ({stu_enroll}) from institution.",
    ))
    db.commit()
    return {"deleted": True, "id": student_id, "message": f"Removed student '{stu_name}'."}


@router.get("/current/timetable")
def api_list_timetable_entries(
    class_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    q = (
        db.query(TimetableEntry)
        .options(
            joinedload(TimetableEntry.class_obj),
            joinedload(TimetableEntry.subject),
            joinedload(TimetableEntry.faculty).joinedload(Faculty.user),
        )
        .filter(TimetableEntry.institution_id == institution.id)
    )
    if membership.role == MembershipRole.CLASS_CR.value:
        if class_id is not None and class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only view timetable for their assigned class.")
        q = q.filter(TimetableEntry.class_id == membership.cr_class_id)
    elif class_id is not None:
        q = q.filter(TimetableEntry.class_id == class_id)
    rows = q.order_by(TimetableEntry.day_of_week.asc(), TimetableEntry.start_time.asc()).all()
    return [
        {
            "id": t.id,
            "class_id": t.class_id,
            "class_name": t.class_obj.name if t.class_obj else "",
            "subject_id": t.subject_id,
            "subject_code": t.subject.code if t.subject else "",
            "subject_name": t.subject.name if t.subject else "",
            "faculty_id": t.faculty_id,
            "faculty_name": t.faculty.user.full_name if t.faculty and t.faculty.user else "",
            "day_of_week": t.day_of_week,
            "start_time": t.start_time.strftime("%H:%M"),
            "end_time": t.end_time.strftime("%H:%M"),
            "room": t.room,
        }
        for t in rows
    ]


@router.post("/current/timetable")
def api_create_timetable_entry(
    req: TimetableCreateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    if membership.role == MembershipRole.CLASS_CR.value and req.class_id != membership.cr_class_id:
        raise HTTPException(status_code=403, detail="Class CR can only add timetable slots for their assigned class.")
    cls = db.query(Class).filter(Class.id == req.class_id, Class.institution_id == institution.id).first()
    sub = db.query(Subject).filter(Subject.id == req.subject_id, Subject.institution_id == institution.id).first()
    fac = db.query(Faculty).filter(Faculty.id == req.faculty_id, Faculty.institution_id == institution.id).first()
    if not cls or not sub or not fac:
        raise HTTPException(status_code=404, detail="Class, Subject, or Faculty not found in this institution.")

    st = datetime.datetime.strptime(req.start_time, "%H:%M").time()
    et = datetime.datetime.strptime(req.end_time, "%H:%M").time()
    entry = TimetableEntry(
        institution_id=institution.id,
        class_id=cls.id,
        subject_id=sub.id,
        faculty_id=fac.id,
        day_of_week=req.day_of_week,
        start_time=st,
        end_time=et,
        room=req.room.strip(),
        effective_from=req.effective_from,
        effective_until=req.effective_until,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return {"id": entry.id, "message": "Timetable entry created"}
