from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db, utc_now
from app.auth.deps import (
    get_active_institution, get_current_membership,
    require_student, require_faculty_or_cr, require_class_cr_or_admin,
)
from app.models.schema import (
    Institution, InstitutionMembership, MembershipRole, Student, Device,
    DeviceReplacementRequest, DeviceResetLog, AuditLog,
)
from app.schemas.pydantic_models import (
    DeviceRegisterRequest, DeviceRegisterResponse,
    DeviceStatusResponse, DeviceResetRequest, DeviceResetResponse,
    DeviceReplacementRequestCreate, DeviceReplacementRequestReview,
)
from app.services.device_service import (
    register_student_device, get_student_device_status, reset_student_device,
)

router = APIRouter()


@router.post("/register", response_model=DeviceRegisterResponse)
def api_register_device(
    req: DeviceRegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_student),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")
    existing_cookie_token = req.device_token or request.headers.get("X-Device-Token") or request.cookies.get("smartattend_device_id")

    res = register_student_device(
        db=db,
        student_user_id=membership.user_id,
        institution_id=institution.id,
        client_ip=client_ip,
        user_agent=user_agent,
        requested_token=existing_cookie_token,
    )

    response.set_cookie(
        key="smartattend_device_id",
        value=res["device_token"],
        max_age=365 * 24 * 3600,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
    )
    response.set_cookie(
        key="smartattend_device_secret",
        value=res["device_secret"],
        max_age=365 * 24 * 3600,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
    )
    return res


@router.get("/status", response_model=DeviceStatusResponse)
def api_get_device_status(
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    cookie_token = request.headers.get("X-Device-Token") or request.cookies.get("smartattend_device_id")
    cookie_secret = request.headers.get("X-Device-Secret") or request.cookies.get("smartattend_device_secret")

    return get_student_device_status(
        db=db,
        user_id=membership.user_id,
        institution_id=institution.id,
        cookie_token=cookie_token,
        cookie_secret=cookie_secret,
    )


@router.post("/reset", response_model=DeviceResetResponse)
def api_reset_device(
    req: DeviceResetRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    if membership.role == MembershipRole.CLASS_CR.value:
        stu = db.query(Student).filter(
            Student.id == req.student_id,
            Student.institution_id == institution.id,
        ).first()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found in this institution.")
        if stu.class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only reset devices for their assigned class.")

    client_ip = request.client.host if request.client else "unknown"
    return reset_student_device(
        db=db,
        faculty_user_id=membership.user_id,
        institution_id=institution.id,
        student_id=req.student_id,
        reason=req.reason,
        client_ip=client_ip,
    )


@router.get("")
def api_list_registered_devices(
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    q = (
        db.query(Device)
        .options(joinedload(Device.student).joinedload(Student.user))
        .filter(Device.institution_id == institution.id)
    )
    if membership.role == MembershipRole.CLASS_CR.value:
        q = q.join(Student, Device.student_id == Student.id).filter(
            Student.class_id == membership.cr_class_id
        )
    if status_filter:
        q = q.filter(Device.status == status_filter.strip().upper())
    rows = q.order_by(Device.registered_at.desc()).limit(300).all()
    return [
        {
            "id": d.id,
            "student_id": d.student_id,
            "student_name": d.student.user.full_name if d.student and d.student.user else "Unclaimed",
            "enrollment_no": d.student.enrollment_no if d.student else "-",
            "roll_no": d.student.roll_no if d.student else "-",
            "device_token_masked": (
                f"{d.device_token[:8]}...{d.device_token[-4:]}"
                if d.device_token and len(d.device_token) > 12
                else d.device_token
            ),
            "status": d.status,
            "user_agent": (d.user_agent or "")[:120],
            "registered_at": d.registered_at.isoformat() if d.registered_at else None,
            "last_used_at": d.last_used_at.isoformat() if d.last_used_at else None,
            "revoked_at": d.revoked_at.isoformat() if d.revoked_at else None,
            "revocation_reason": d.revocation_reason,
        }
        for d in rows
    ]


@router.post("/requests")
def api_create_replacement_request(
    req: DeviceReplacementRequestCreate,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_student),
):
    student = db.query(Student).filter(
        Student.user_id == membership.user_id,
        Student.institution_id == institution.id,
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found.")

    existing = db.query(DeviceReplacementRequest).filter(
        DeviceReplacementRequest.institution_id == institution.id,
        DeviceReplacementRequest.student_id == student.id,
        DeviceReplacementRequest.status == "PENDING",
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail="You already have a pending device replacement request awaiting review.",
        )

    row = DeviceReplacementRequest(
        institution_id=institution.id,
        student_id=student.id,
        reason=req.reason.strip(),
        status="PENDING",
    )
    db.add(row)
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="DEVICE_REPLACEMENT_REQUESTED",
        entity="DeviceReplacementRequest",
        entity_id=str(student.id),
        details=f"Student {student.enrollment_no} requested device replacement. Reason: {req.reason.strip()}",
        ip_address=request.client.host if request.client else None,
    ))
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "status": row.status,
        "reason": row.reason,
        "created_at": row.created_at.isoformat(),
        "message": "Replacement request submitted for administrator approval.",
    }


@router.get("/requests")
def api_list_replacement_requests(
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    q = (
        db.query(DeviceReplacementRequest)
        .options(joinedload(DeviceReplacementRequest.student).joinedload(Student.user))
        .filter(DeviceReplacementRequest.institution_id == institution.id)
    )
    if membership.role == "STUDENT":
        student = db.query(Student).filter(
            Student.user_id == membership.user_id,
            Student.institution_id == institution.id,
        ).first()
        if not student:
            return []
        q = q.filter(DeviceReplacementRequest.student_id == student.id)
    elif membership.role == MembershipRole.CLASS_CR.value:
        q = q.join(Student, DeviceReplacementRequest.student_id == Student.id).filter(
            Student.class_id == membership.cr_class_id
        )
    if status_filter:
        q = q.filter(DeviceReplacementRequest.status == status_filter.strip().upper())

    rows = q.order_by(DeviceReplacementRequest.created_at.desc()).limit(200).all()
    return [
        {
            "id": r.id,
            "student_id": r.student_id,
            "student_name": r.student.user.full_name if r.student and r.student.user else "-",
            "enrollment_no": r.student.enrollment_no if r.student else "-",
            "roll_no": r.student.roll_no if r.student else "-",
            "reason": r.reason,
            "status": r.status,
            "review_note": r.review_note,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
        }
        for r in rows
    ]


@router.post("/requests/{request_id}/review")
def api_review_replacement_request(
    request_id: int,
    req: DeviceReplacementRequestReview,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty_or_cr),
):
    row = db.query(DeviceReplacementRequest).options(
        joinedload(DeviceReplacementRequest.student)
    ).filter(
        DeviceReplacementRequest.id == request_id,
        DeviceReplacementRequest.institution_id == institution.id,
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Device replacement request not found.")
    if membership.role == MembershipRole.CLASS_CR.value:
        if not row.student or row.student.class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only review requests for their assigned class.")
    if row.status != "PENDING":
        raise HTTPException(status_code=400, detail=f"Request is already {row.status}.")

    decision = (req.decision or "").strip().upper()
    if decision not in ("APPROVE", "REJECT"):
        raise HTTPException(status_code=400, detail="decision must be APPROVE or REJECT.")

    client_ip = request.client.host if request.client else None
    now = utc_now()
    note = (req.review_note or "").strip()

    if decision == "APPROVE":
        reset_res = reset_student_device(
            db=db,
            faculty_user_id=membership.user_id,
            institution_id=institution.id,
            student_id=row.student_id,
            reason=note or row.reason or "Approved replacement request",
            client_ip=client_ip,
        )
        row.status = "APPROVED"
        row.reviewed_by_user_id = membership.user_id
        row.review_note = note or "Approved"
        row.reviewed_at = now
        db.commit()
        return {
            "id": row.id,
            "status": row.status,
            "revoked_count": reset_res["revoked_count"],
            "message": "Request approved and previous device revoked. Student can now bind a replacement phone.",
        }

    row.status = "REJECTED"
    row.reviewed_by_user_id = membership.user_id
    row.review_note = note or "Rejected"
    row.reviewed_at = now
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="DEVICE_REPLACEMENT_REJECTED",
        entity="DeviceReplacementRequest",
        entity_id=str(row.id),
        details=f"Rejected device replacement request #{row.id}. Note: {note or 'N/A'}",
        ip_address=client_ip,
    ))
    db.commit()
    return {
        "id": row.id,
        "status": row.status,
        "message": "Device replacement request rejected.",
    }
