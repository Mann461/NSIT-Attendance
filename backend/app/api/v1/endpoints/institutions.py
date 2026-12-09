import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, set_tenant_context
from app.models.schema import (
    Institution, InstitutionStatus, InstitutionMembership,
    Class, Subject, TimetableEntry, Student, Faculty, AuditLog,
)
from app.schemas.pydantic_models import (
    InstitutionRegisterRequest, InstitutionSettingsUpdateRequest,
    ClassCreateRequest, SubjectCreateRequest, TimetableCreateRequest,
)
from app.auth.deps import (
    get_active_institution, get_current_membership,
    require_institution_admin, require_faculty,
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
        "academic_year", "timezone", "primary_color", "accent_color",
        "min_attendance_threshold", "default_session_duration_minutes",
        "require_presence_code", "allow_faculty_device_reset",
    ):
        val = getattr(req, field)
        if val is not None:
            setattr(s, field, val)

    if req.logo_url is not None:
        institution.logo_url = req.logo_url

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
    rows = db.query(Class).filter(Class.institution_id == institution.id).order_by(Class.id.asc()).all()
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
    membership: InstitutionMembership = Depends(require_institution_admin),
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
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty),
):
    rows = (
        db.query(Faculty)
        .options(joinedload(Faculty.user))
        .filter(Faculty.institution_id == institution.id)
        .order_by(Faculty.id.asc())
        .all()
    )
    return [
        {
            "id": f.id,
            "user_id": f.user_id,
            "full_name": f.user.full_name,
            "email": f.user.email,
            "employee_code": f.employee_code,
            "department": f.department,
            "abbreviation": f.abbreviation,
        }
        for f in rows
    ]


@router.get("/current/students")
def api_list_students(
    class_id: Optional[int] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty),
):
    q = (
        db.query(Student)
        .options(joinedload(Student.user))
        .filter(Student.institution_id == institution.id)
    )
    if class_id is not None:
        q = q.filter(Student.class_id == class_id)
    total = q.count()
    rows = q.order_by(Student.roll_no.asc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "items": [
            {
                "id": s.id,
                "user_id": s.user_id,
                "full_name": s.user.full_name,
                "email": s.user.email,
                "enrollment_no": s.enrollment_no,
                "roll_no": s.roll_no,
                "class_id": s.class_id,
                "semester": s.semester,
                "branch": s.branch,
            }
            for s in rows
        ],
    }


@router.post("/current/timetable")
def api_create_timetable_entry(
    req: TimetableCreateRequest,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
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
