from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.deps import (
    get_active_institution, require_student, require_faculty_or_cr,
)
from app.models.schema import Institution, InstitutionMembership, MembershipRole, Student, Class
from app.services.report_service import (
    calculate_student_overall_dashboard, get_admin_dashboard_summary,
)

router = APIRouter()


@router.get("/student")
def get_student_dashboard(
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_student),
):
    student = db.query(Student).filter(
        Student.user_id == membership.user_id,
        Student.institution_id == institution.id,
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found in this institution.")

    return calculate_student_overall_dashboard(db, student.id, institution.id)


@router.get("/admin")
def get_admin_dashboard(
    class_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    resolved_class_id = class_id
    if membership.role == MembershipRole.CLASS_CR.value:
        if resolved_class_id is not None and resolved_class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only access their assigned class.")
        resolved_class_id = membership.cr_class_id
    elif resolved_class_id is not None:
        cls = db.query(Class).filter(
            Class.id == resolved_class_id,
            Class.institution_id == institution.id,
        ).first()
        if not cls:
            raise HTTPException(status_code=404, detail="Class not found in this institution.")

    return get_admin_dashboard_summary(db, institution_id=institution.id, class_id=resolved_class_id)
