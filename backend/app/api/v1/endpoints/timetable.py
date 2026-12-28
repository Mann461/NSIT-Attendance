import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db, current_ist_date
from app.services.timetable_service import get_today_schedule
from app.auth.deps import get_active_institution, get_current_membership
from app.models.schema import (
    Institution, InstitutionMembership, MembershipRole, Student, Faculty, Class,
)

router = APIRouter()


@router.get("/schedule")
def get_schedule(
    date_str: Optional[str] = Query(None, alias="date"),
    class_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    if date_str:
        try:
            target_date = datetime.datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            target_date = current_ist_date()
    else:
        target_date = current_ist_date()

    # Validate explicit class_id belongs to active institution
    resolved_class_id = class_id
    if membership.role == MembershipRole.CLASS_CR.value:
        if not membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR is not assigned to a class.")
        if resolved_class_id is not None and resolved_class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only access their assigned class.")
        resolved_class_id = membership.cr_class_id
    elif resolved_class_id is not None:
        cls = db.query(Class).filter(
            Class.id == resolved_class_id,
            Class.institution_id == institution.id,
        ).first()
        if not cls:
            raise HTTPException(status_code=404, detail="Class not found in this institution")
    elif membership.role == MembershipRole.STUDENT.value:
        student = db.query(Student).filter(
            Student.user_id == membership.user_id,
            Student.institution_id == institution.id,
        ).first()
        if student:
            resolved_class_id = student.class_id

    faculty_id = None
    if membership.role == MembershipRole.FACULTY.value:
        fac = db.query(Faculty).filter(
            Faculty.user_id == membership.user_id,
            Faculty.institution_id == institution.id,
        ).first()
        if fac:
            faculty_id = fac.id

    schedule = get_today_schedule(
        db,
        target_date=target_date,
        institution_id=institution.id,
        class_id=resolved_class_id,
        faculty_id=faculty_id,
    )

    return {
        "institution_id": institution.id,
        "institution_name": institution.name,
        "date": target_date.isoformat(),
        "day_name": target_date.strftime("%A"),
        "lectures": schedule,
    }
