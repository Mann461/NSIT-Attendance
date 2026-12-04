from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.deps import (
    get_active_institution, require_faculty, require_institution_admin,
)
from app.models.schema import Institution, InstitutionMembership, AuditLog, Class, Subject
from app.services.report_service import generate_excel_attendance_sheet, generate_csv_attendance_sheet

router = APIRouter()


def _validate_class_subject_scope(
    db: Session,
    institution_id: int,
    class_id: Optional[int],
    subject_id: Optional[int],
):
    if class_id is not None:
        cls = db.query(Class).filter(Class.id == class_id, Class.institution_id == institution_id).first()
        if not cls:
            raise HTTPException(status_code=404, detail="Class not found in active institution")
    if subject_id is not None:
        sub = db.query(Subject).filter(Subject.id == subject_id, Subject.institution_id == institution_id).first()
        if not sub:
            raise HTTPException(status_code=404, detail="Subject not found in active institution")


@router.get("/export/excel")
def export_excel(
    class_id: Optional[int] = Query(None),
    subject_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty),
):
    _validate_class_subject_scope(db, institution.id, class_id, subject_id)
    excel_bytes = generate_excel_attendance_sheet(
        db, institution_id=institution.id, class_id=class_id, subject_id=subject_id
    )
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename=Lesson_Attendance_Sheet_Sub_{subject_id or 'all'}.xlsx"
        },
    )


@router.get("/export/csv")
def export_csv(
    class_id: Optional[int] = Query(None),
    subject_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty),
):
    _validate_class_subject_scope(db, institution.id, class_id, subject_id)
    csv_data = generate_csv_attendance_sheet(
        db, institution_id=institution.id, class_id=class_id, subject_id=subject_id
    )
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={
            "Content-Disposition": f"attachment; filename=Lesson_Attendance_Sheet_Sub_{subject_id or 'all'}.csv"
        },
    )


@router.get("/audit-logs")
def get_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.institution_id == institution.id)
        .order_by(AuditLog.timestamp.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": log.id,
            "user_name": log.user.full_name if log.user else "System",
            "action": log.action,
            "entity": log.entity,
            "entity_id": log.entity_id,
            "details": log.details,
            "ip_address": log.ip_address,
            "timestamp": log.timestamp.strftime("%Y-%m-%d %H:%M:%S"),
        }
        for log in logs
    ]
