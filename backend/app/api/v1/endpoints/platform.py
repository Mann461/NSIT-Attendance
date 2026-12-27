from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db, utc_now
from app.auth.deps import require_platform_admin
from app.models.schema import (
    Institution, InstitutionStatus, InstitutionMembership, InstitutionSettings,
    InstitutionInvite, UsageMetrics, BulkImportJob, UserSession,
    PasswordResetToken, DeviceReplacementRequest,
    User, Student, Faculty, Class, Subject, TimetableEntry, ScheduledLecture,
    AttendanceSession, SessionPresenceWindow, AttendanceRecord,
    Device, DeviceResetLog, AuditLog,
)
from app.schemas.pydantic_models import InstitutionApprovalRequest

router = APIRouter()


@router.get("/overview")
def api_platform_overview(
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    total_inst = db.query(func.count(Institution.id)).scalar() or 0
    active_inst = db.query(func.count(Institution.id)).filter(Institution.status == InstitutionStatus.ACTIVE.value).scalar() or 0
    pending_inst = db.query(func.count(Institution.id)).filter(Institution.status == InstitutionStatus.PENDING.value).scalar() or 0
    suspended_inst = db.query(func.count(Institution.id)).filter(Institution.status == InstitutionStatus.SUSPENDED.value).scalar() or 0
    total_users = db.query(func.count(User.id)).scalar() or 0
    total_students = db.query(func.count(Student.id)).scalar() or 0
    total_faculty = db.query(func.count(Faculty.id)).scalar() or 0
    total_sessions = db.query(func.count(AttendanceSession.id)).scalar() or 0
    total_marks = db.query(func.count(AttendanceRecord.id)).scalar() or 0

    return {
        "total_institutions": total_inst,
        "active_institutions": active_inst,
        "pending_approvals": pending_inst,
        "suspended_institutions": suspended_inst,
        "total_users": total_users,
        "total_students": total_students,
        "total_faculty": total_faculty,
        "total_sessions": total_sessions,
        "total_attendance_records": total_marks,
    }


@router.get("/institutions")
def api_platform_list_institutions(
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    q = db.query(Institution)
    if status_filter:
        q = q.filter(Institution.status == status_filter.strip().upper())
    total = q.count()
    insts = q.order_by(Institution.created_at.desc()).offset(offset).limit(limit).all()

    items = []
    for inst in insts:
        stu_cnt = db.query(func.count(Student.id)).filter(Student.institution_id == inst.id).scalar() or 0
        fac_cnt = db.query(func.count(Faculty.id)).filter(Faculty.institution_id == inst.id).scalar() or 0
        mem_cnt = db.query(func.count(InstitutionMembership.id)).filter(InstitutionMembership.institution_id == inst.id).scalar() or 0
        sess_cnt = db.query(func.count(AttendanceSession.id)).filter(AttendanceSession.institution_id == inst.id).scalar() or 0
        items.append({
            "id": inst.id,
            "name": inst.name,
            "slug": inst.slug,
            "official_email": inst.official_email,
            "institution_type": inst.institution_type,
            "contact_person": inst.contact_person,
            "contact_phone": inst.contact_phone,
            "website": inst.website,
            "status": inst.status,
            "created_at": inst.created_at.isoformat() if inst.created_at else None,
            "approved_at": inst.approved_at.isoformat() if inst.approved_at else None,
            "usage": {
                "students": stu_cnt,
                "faculty": fac_cnt,
                "members": mem_cnt,
                "sessions": sess_cnt,
            },
        })
    return {"total": total, "items": items}


@router.post("/institutions/{institution_id}/status")
def api_platform_update_institution_status(
    institution_id: int,
    req: InstitutionApprovalRequest,
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found.")

    target_status = (req.status or "").strip().upper()
    if target_status not in (InstitutionStatus.ACTIVE.value, InstitutionStatus.SUSPENDED.value):
        raise HTTPException(status_code=400, detail="Status must be ACTIVE or SUSPENDED.")

    inst.status = target_status
    if target_status == InstitutionStatus.ACTIVE.value:
        inst.approved_at = utc_now()
        inst.approved_by_user_id = platform_admin.id

    db.add(AuditLog(
        institution_id=inst.id,
        user_id=platform_admin.id,
        action=f"PLATFORM_INSTITUTION_{target_status}",
        entity="Institution",
        entity_id=str(inst.id),
        details=f"Platform Admin set institution '{inst.slug}' status to {target_status}. Reason: {req.reason or 'N/A'}",
    ))
    db.commit()
    return {
        "institution_id": inst.id,
        "slug": inst.slug,
        "status": inst.status,
        "message": f"Institution {inst.name} is now {inst.status}.",
    }


@router.delete("/institutions/{institution_id}")
def api_platform_delete_institution(
    institution_id: int,
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found.")

    inst_name = inst.name
    inst_slug = inst.slug

    # Remove institution-owned records safely in FK order
    for model in (
        AttendanceRecord,
        SessionPresenceWindow,
        AttendanceSession,
        ScheduledLecture,
        TimetableEntry,
        DeviceReplacementRequest,
        DeviceResetLog,
        Device,
        Student,
        Faculty,
        Subject,
        Class,
        BulkImportJob,
        InstitutionInvite,
        UsageMetrics,
        InstitutionSettings,
        InstitutionMembership,
        UserSession,
        AuditLog,
    ):
        db.query(model).filter(model.institution_id == institution_id).delete(synchronize_session=False)

    db.delete(inst)
    db.add(AuditLog(
        institution_id=None,
        user_id=platform_admin.id,
        action="PLATFORM_INSTITUTION_DELETED",
        entity="Institution",
        entity_id=str(institution_id),
        details=f"Platform Admin removed institution '{inst_name}' ({inst_slug}).",
    ))
    db.commit()
    return {"deleted": True, "institution_id": institution_id, "message": f"Removed institution '{inst_name}'."}


@router.get("/users")
def api_platform_list_users(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    total = db.query(func.count(User.id)).scalar() or 0
    users = db.query(User).order_by(User.id.asc()).offset(offset).limit(limit).all()
    items = []
    for u in users:
        ms = db.query(InstitutionMembership).filter(InstitutionMembership.user_id == u.id).all()
        items.append({
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "is_platform_admin": bool(u.is_platform_admin),
            "is_active": bool(u.is_active),
            "institutions_count": len(ms),
            "created_at": u.created_at.isoformat() if u.created_at else None,
        })
    return {"total": total, "items": items}


@router.delete("/users/{user_id}")
def api_platform_delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    if user_id == platform_admin.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own active account.")

    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    stu_count = db.query(func.count(Student.id)).filter(Student.user_id == user_id).scalar() or 0
    fac_count = db.query(func.count(Faculty.id)).filter(Faculty.user_id == user_id).scalar() or 0
    if stu_count > 0 or fac_count > 0:
        raise HTTPException(
            status_code=400,
            detail=(
                "Cannot delete a user who still has active student or faculty records. "
                "Remove their institution first."
            ),
        )

    target_email = target.email
    target_name = target.full_name

    # Reassign non-nullable historical actor references to preserve integrity
    db.query(BulkImportJob).filter(BulkImportJob.uploaded_by_user_id == user_id).update(
        {BulkImportJob.uploaded_by_user_id: platform_admin.id}, synchronize_session=False
    )
    db.query(DeviceResetLog).filter(DeviceResetLog.faculty_user_id == user_id).update(
        {DeviceResetLog.faculty_user_id: platform_admin.id}, synchronize_session=False
    )

    # Clear nullable foreign keys referencing the deleted user
    db.query(Institution).filter(Institution.approved_by_user_id == user_id).update(
        {Institution.approved_by_user_id: None}, synchronize_session=False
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

    # Remove owned auth/membership records before deleting user
    db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user_id).delete(synchronize_session=False)
    db.query(UserSession).filter(UserSession.user_id == user_id).delete(synchronize_session=False)
    db.query(InstitutionMembership).filter(InstitutionMembership.user_id == user_id).delete(synchronize_session=False)

    db.delete(target)
    db.add(AuditLog(
        institution_id=None,
        user_id=platform_admin.id,
        action="PLATFORM_USER_DELETED",
        entity="User",
        entity_id=str(user_id),
        details=f"Platform Admin permanently removed user '{target_name}' ({target_email}).",
    ))
    db.commit()
    return {"deleted": True, "user_id": user_id, "message": f"Removed user '{target_email}'."}


@router.get("/audit-logs")
def api_platform_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    platform_admin: User = Depends(require_platform_admin),
):
    logs = (
        db.query(AuditLog)
        .order_by(AuditLog.timestamp.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": l.id,
            "institution_id": l.institution_id,
            "user_name": l.user.full_name if l.user else "System",
            "action": l.action,
            "entity": l.entity,
            "entity_id": l.entity_id,
            "details": l.details,
            "timestamp": l.timestamp.strftime("%Y-%m-%d %H:%M:%S") if l.timestamp else None,
        }
        for l in logs
    ]
