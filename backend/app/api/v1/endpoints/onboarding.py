import datetime
import json
from typing import Optional
from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, UploadFile,
)
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, utc_now
from app.auth.security import generate_invite_token, hash_token
from app.auth.deps import (
    get_active_institution, require_institution_admin, require_class_cr_or_admin,
)
from app.models.schema import (
    Institution, InstitutionMembership, MembershipRole, MembershipStatus,
    InstitutionInvite, InviteStatus, BulkImportJob, BulkImportStatus,
    Student, Faculty, Class, AuditLog,
)
from app.schemas.pydantic_models import (
    InviteCreateRequest, InviteAcceptRequest, ManualAccountCreateRequest,
    MembershipRoleUpdateRequest,
)
from app.services.onboarding_service import (
    create_institution_invite, create_direct_account, admin_reset_member_password,
    verify_invite_token, accept_invite_token,
    suspend_or_reactivate_membership, ALLOWED_INVITE_ROLES,
)
from app.services.bulk_import_service import (
    preview_bulk_import, execute_bulk_import_job, run_bulk_import_background,
)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB upload guard


def _validate_upload(filename: str, content: bytes) -> None:
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 10 MB maximum upload size.")
    lower = (filename or "").lower()
    if not (lower.endswith(".csv") or lower.endswith(".xlsx") or lower.endswith(".xls")):
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload a .csv or .xlsx file.")

router = APIRouter()


# --- Invitations ---
@router.post("/invites")
def api_create_invite(
    req: InviteCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    client_ip = request.client.host if request.client else None
    return create_institution_invite(
        db=db,
        institution_id=institution.id,
        email=req.email,
        role=req.role,
        invited_by_user_id=membership.user_id,
        full_name=req.full_name,
        expires_hours=req.expires_hours,
        metadata=req.metadata,
        client_ip=client_ip,
    )


@router.get("/invites")
def api_list_invites(
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    q = db.query(InstitutionInvite).filter(InstitutionInvite.institution_id == institution.id)
    if status_filter:
        q = q.filter(InstitutionInvite.status == status_filter.strip().upper())
    total = q.count()
    rows = q.order_by(InstitutionInvite.created_at.desc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "items": [
            {
                "id": inv.id,
                "email": inv.email,
                "full_name": inv.full_name,
                "role": inv.role,
                "status": inv.status,
                "expires_at": inv.expires_at.isoformat(),
                "created_at": inv.created_at.isoformat(),
                "accepted_at": inv.accepted_at.isoformat() if inv.accepted_at else None,
            }
            for inv in rows
        ],
    }


@router.post("/invites/{invite_id}/revoke")
def api_revoke_invite(
    invite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    inv = db.query(InstitutionInvite).filter(
        InstitutionInvite.id == invite_id,
        InstitutionInvite.institution_id == institution.id,
    ).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if inv.status != InviteStatus.PENDING.value:
        raise HTTPException(status_code=400, detail=f"Cannot revoke invitation in {inv.status} state.")
    inv.status = InviteStatus.REVOKED.value
    inv.revoked_at = utc_now()
    inv.revoked_by_user_id = membership.user_id

    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="INVITATION_REVOKED",
        entity="InstitutionInvite",
        entity_id=str(inv.id),
        details=f"Revoked invitation for {inv.email}",
        ip_address=request.client.host if request.client else None,
    ))
    db.commit()
    return {"invite_id": inv.id, "status": inv.status}


@router.post("/invites/{invite_id}/reissue")
def api_reissue_invite(
    invite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    inv = db.query(InstitutionInvite).filter(
        InstitutionInvite.id == invite_id,
        InstitutionInvite.institution_id == institution.id,
    ).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if inv.status in (InviteStatus.ACCEPTED.value, InviteStatus.REVOKED.value):
        raise HTTPException(status_code=400, detail=f"Cannot reissue invitation in {inv.status} state.")

    raw_token = generate_invite_token()
    inv.token_hash = hash_token(raw_token)
    inv.status = InviteStatus.PENDING.value
    inv.expires_at = utc_now() + datetime.timedelta(hours=72)

    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="INVITATION_REISSUED",
        entity="InstitutionInvite",
        entity_id=str(inv.id),
        details=f"Reissued activation link for {inv.email}",
        ip_address=request.client.host if request.client else None,
    ))
    db.commit()
    return {
        "invite_id": inv.id,
        "email": inv.email,
        "full_name": inv.full_name,
        "role": inv.role,
        "invite_token": raw_token,
        "expires_at": inv.expires_at.isoformat(),
    }


@router.post("/invites/reissue-pending")
def api_reissue_all_pending_invites(
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    pending_rows = db.query(InstitutionInvite).filter(
        InstitutionInvite.institution_id == institution.id,
        InstitutionInvite.status == InviteStatus.PENDING.value,
    ).order_by(InstitutionInvite.id.asc()).all()

    issued = []
    new_exp = utc_now() + datetime.timedelta(hours=72)
    for inv in pending_rows:
        raw_token = generate_invite_token()
        inv.token_hash = hash_token(raw_token)
        inv.expires_at = new_exp
        issued.append({
            "invite_id": inv.id,
            "email": inv.email,
            "full_name": inv.full_name,
            "role": inv.role,
            "invite_token": raw_token,
            "expires_at": new_exp.isoformat(),
        })

    if issued:
        db.add(AuditLog(
            institution_id=institution.id,
            user_id=membership.user_id,
            action="BULK_INVITATIONS_REISSUED",
            entity="InstitutionInvite",
            entity_id=str(institution.id),
            details=f"Reissued {len(issued)} pending onboarding links",
            ip_address=request.client.host if request.client else None,
        ))
        db.commit()

    return {"count": len(issued), "invites": issued}


@router.get("/invites/verify")
def api_verify_invite(
    token: str = Query(...),
    db: Session = Depends(get_db),
):
    return verify_invite_token(db, token)


@router.post("/invites/accept")
def api_accept_invite(
    req: InviteAcceptRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return accept_invite_token(
        db=db,
        raw_token=req.token,
        full_name=req.full_name,
        password=req.password,
        client_ip=request.client.host if request.client else None,
    )


# --- Manual Account Creation (Supports both Direct Temp-Password & Invite-Backed) ---
@router.post("/accounts/manual")
def api_manual_create_account(
    req: ManualAccountCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    role_upper = (req.role or "").strip().upper()
    if role_upper not in ALLOWED_INVITE_ROLES:
        raise HTTPException(status_code=403, detail="Invalid role. Cannot grant PLATFORM_ADMIN.")

    if membership.role == MembershipRole.CLASS_CR.value:
        if role_upper != MembershipRole.STUDENT.value:
            raise HTTPException(status_code=403, detail="Class CR can only add Student accounts for their assigned class.")
        if req.class_id is not None and req.class_id != membership.cr_class_id:
            raise HTTPException(status_code=403, detail="Class CR can only add students to their assigned class.")
        req.class_id = membership.cr_class_id

    metadata = {}
    if role_upper == MembershipRole.STUDENT.value:
        if req.class_id is not None:
            cls = db.query(Class).filter(
                Class.id == req.class_id,
                Class.institution_id == institution.id,
            ).first()
            if not cls:
                raise HTTPException(status_code=404, detail="Class not found in this institution.")
        if req.enrollment_no:
            dup_enr = db.query(Student).filter(
                Student.institution_id == institution.id,
                Student.enrollment_no == req.enrollment_no.strip(),
            ).first()
            if dup_enr:
                raise HTTPException(status_code=409, detail="Enrollment number already exists in this institution.")
        metadata = {
            "enrollment_no": req.enrollment_no,
            "roll_no": req.roll_no,
            "class_id": req.class_id,
            "semester": req.semester or "I",
            "branch": req.branch or "General",
        }
    elif role_upper == MembershipRole.FACULTY.value:
        if req.employee_code:
            dup_emp = db.query(Faculty).filter(
                Faculty.institution_id == institution.id,
                Faculty.employee_code == req.employee_code.strip(),
            ).first()
            if dup_emp:
                raise HTTPException(status_code=409, detail="Employee code already exists in this institution.")
        metadata = {
            "employee_code": req.employee_code,
            "department": req.department or "General",
            "abbreviation": req.abbreviation,
        }

    mode = (req.onboarding_mode or "invite").strip().lower()
    if mode == "direct":
        return create_direct_account(
            db=db,
            institution_id=institution.id,
            email=req.email,
            full_name=req.full_name,
            role=role_upper,
            created_by_user_id=membership.user_id,
            metadata=metadata,
            client_ip=request.client.host if request.client else None,
        )

    return create_institution_invite(
        db=db,
        institution_id=institution.id,
        email=req.email,
        role=role_upper,
        invited_by_user_id=membership.user_id,
        full_name=req.full_name,
        metadata=metadata,
        client_ip=request.client.host if request.client else None,
    )


@router.post("/accounts/direct")
def api_direct_create_account(
    req: ManualAccountCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    """Creates an active user account immediately with a unique temporary password."""
    req.onboarding_mode = "direct"
    return api_manual_create_account(req, request, db, institution, membership)


@router.post("/members/{membership_id}/reset-password")
def api_admin_reset_member_password(
    membership_id: int,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_class_cr_or_admin),
):
    if membership.role == MembershipRole.CLASS_CR.value:
        target_m = db.query(InstitutionMembership).filter(
            InstitutionMembership.id == membership_id,
            InstitutionMembership.institution_id == institution.id,
        ).first()
        if not target_m:
            raise HTTPException(status_code=404, detail="Membership not found in this institution.")
        stu = db.query(Student).filter(
            Student.user_id == target_m.user_id,
            Student.institution_id == institution.id,
        ).first()
        if not stu or stu.class_id != membership.cr_class_id or target_m.role != MembershipRole.STUDENT.value:
            raise HTTPException(status_code=403, detail="Class CR can only reset passwords for students in their assigned class.")

    return admin_reset_member_password(
        db=db,
        institution_id=institution.id,
        membership_id=membership_id,
        actor_user_id=membership.user_id,
        client_ip=request.client.host if request.client else None,
    )


# --- Member Management ---
@router.get("/members")
def api_list_members(
    role: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    q = (
        db.query(InstitutionMembership)
        .options(joinedload(InstitutionMembership.user))
        .filter(InstitutionMembership.institution_id == institution.id)
    )
    if role:
        q = q.filter(InstitutionMembership.role == role.strip().upper())
    total = q.count()
    rows = q.order_by(InstitutionMembership.id.asc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "items": [
            {
                "membership_id": m.id,
                "user_id": m.user_id,
                "email": m.user.email,
                "full_name": m.user.full_name,
                "role": m.role,
                "status": m.status,
                "must_change_password": bool(getattr(m.user, "must_change_password", False)),
                "is_active": bool(m.user.is_active),
                "joined_at": m.joined_at.isoformat() if m.joined_at else None,
            }
            for m in rows
        ],
    }


@router.patch("/members/{membership_id}/role")
def api_update_member_role(
    membership_id: int,
    req: MembershipRoleUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    target_role = (req.role or "").strip().upper()
    if target_role not in ALLOWED_INVITE_ROLES:
        raise HTTPException(status_code=403, detail="Invalid role.")
    target = db.query(InstitutionMembership).filter(
        InstitutionMembership.id == membership_id,
        InstitutionMembership.institution_id == institution.id,
    ).first()
    if not target:
        raise HTTPException(status_code=404, detail="Membership not found.")

    if target.role == MembershipRole.INSTITUTION_ADMIN.value and target_role != MembershipRole.INSTITUTION_ADMIN.value:
        admin_cnt = db.query(InstitutionMembership).filter(
            InstitutionMembership.institution_id == institution.id,
            InstitutionMembership.role == MembershipRole.INSTITUTION_ADMIN.value,
            InstitutionMembership.status == MembershipStatus.ACTIVE.value,
        ).count()
        if admin_cnt <= 1:
            raise HTTPException(status_code=400, detail="Cannot demote the last active Institution Admin.")

    old_role = target.role
    target.role = target_role
    db.add(AuditLog(
        institution_id=institution.id,
        user_id=membership.user_id,
        action="MEMBERSHIP_ROLE_UPDATED",
        entity="InstitutionMembership",
        entity_id=str(target.id),
        details=f"Updated role from {old_role} to {target_role}",
        ip_address=request.client.host if request.client else None,
    ))
    db.commit()
    return {"membership_id": target.id, "role": target.role}


@router.post("/members/{membership_id}/suspend")
def api_suspend_member(
    membership_id: int,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    updated = suspend_or_reactivate_membership(
        db, institution.id, membership_id, MembershipStatus.SUSPENDED.value,
        membership.user_id, request.client.host if request.client else None,
    )
    return {"membership_id": updated.id, "status": updated.status}


@router.post("/members/{membership_id}/reactivate")
def api_reactivate_member(
    membership_id: int,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    updated = suspend_or_reactivate_membership(
        db, institution.id, membership_id, MembershipStatus.ACTIVE.value,
        membership.user_id, request.client.host if request.client else None,
    )
    return {"membership_id": updated.id, "status": updated.status}


# --- Bulk CSV & Excel Onboarding ---
@router.post("/bulk/preview")
async def api_bulk_preview(
    file: UploadFile = File(...),
    import_type: str = Form("STUDENT"),
    column_mapping: Optional[str] = Form(None),
    on_existing: str = Form("create_only"),
    replace_existing_timetable: bool = Form(False),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    content = await file.read()
    _validate_upload(file.filename or "upload.csv", content)
    mapping_dict = None
    if column_mapping:
        try:
            mapping_dict = json.loads(column_mapping)
        except Exception:
            raise HTTPException(status_code=400, detail="column_mapping must be valid JSON.")
    return preview_bulk_import(
        db=db,
        institution_id=institution.id,
        import_type=import_type,
        file_bytes=content,
        filename=file.filename or "upload.csv",
        column_mapping=mapping_dict,
        on_existing=on_existing,
        replace_existing_timetable=replace_existing_timetable,
    )


@router.post("/bulk/commit")
async def api_bulk_commit(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    import_type: str = Form("STUDENT"),
    column_mapping: Optional[str] = Form(None),
    onboarding_mode: str = Form("invite"),
    on_existing: str = Form("create_only"),
    replace_existing_timetable: bool = Form(False),
    async_mode: bool = Form(False),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    content = await file.read()
    _validate_upload(file.filename or "upload.csv", content)
    mapping_dict = None
    if column_mapping:
        try:
            mapping_dict = json.loads(column_mapping)
        except Exception:
            raise HTTPException(status_code=400, detail="column_mapping must be valid JSON.")

    preview = preview_bulk_import(
        db=db,
        institution_id=institution.id,
        import_type=import_type,
        file_bytes=content,
        filename=file.filename or "upload.csv",
        column_mapping=mapping_dict,
        on_existing=on_existing,
        replace_existing_timetable=replace_existing_timetable,
    )

    # Idempotency check applies to create_only mode, EXCEPT in direct mode when previously imported
    # students/faculty were later deleted (leaving valid_count > 0 to re-create).
    if preview["on_existing"] != "upsert" and (
        onboarding_mode.strip().lower() != "direct" or preview["valid_count"] == 0
    ):
        existing_job = db.query(BulkImportJob).filter(
            BulkImportJob.institution_id == institution.id,
            BulkImportJob.import_type == preview["import_type"],
            BulkImportJob.file_hash == preview["file_hash"],
            BulkImportJob.status == BulkImportStatus.COMPLETED.value,
            BulkImportJob.success_count > 0,
        ).first()
        if existing_job:
            return {
                "job_id": existing_job.id,
                "idempotent_replay": True,
                "status": existing_job.status,
                "total_rows": existing_job.total_rows,
                "success_count": existing_job.success_count,
                "skipped_count": existing_job.skipped_count,
                "error_count": existing_job.error_count,
                "errors": json.loads(existing_job.errors_json or "[]"),
            }

    # Do not lock file_hash with an empty failed import when zero rows are actionable
    if preview["valid_count"] == 0:
        raise HTTPException(
            status_code=400,
            detail="No new or updatable rows found in uploaded file. Fix the reported validation errors before committing.",
        )

    job = BulkImportJob(
        institution_id=institution.id,
        uploaded_by_user_id=membership.user_id,
        import_type=preview["import_type"],
        filename=preview["filename"],
        file_hash=preview["file_hash"],
        status=BulkImportStatus.PENDING.value,
        total_rows=preview["total_rows"],
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    if async_mode or preview["total_rows"] > 100:
        if onboarding_mode.strip().lower() != "direct":
            background_tasks.add_task(
                run_bulk_import_background,
                job.id,
                institution.id,
                membership.user_id,
                preview["import_type"],
                content,
                preview["filename"],
                mapping_dict,
                onboarding_mode,
                preview["on_existing"],
                preview["replace_existing_timetable"],
            )
            return {
                "job_id": job.id,
                "idempotent_replay": False,
                "status": job.status,
                "total_rows": job.total_rows,
                "background": True,
            }

    completed = execute_bulk_import_job(
        db=db,
        job_id=job.id,
        institution_id=institution.id,
        uploaded_by_user_id=membership.user_id,
        import_type=preview["import_type"],
        file_bytes=content,
        filename=preview["filename"],
        column_mapping=mapping_dict,
        onboarding_mode=onboarding_mode,
        on_existing=preview["on_existing"],
        replace_existing_timetable=preview["replace_existing_timetable"],
    )
    return {
        "job_id": completed.id,
        "idempotent_replay": False,
        "status": completed.status,
        "total_rows": completed.total_rows,
        "success_count": completed.success_count,
        "created_count": getattr(completed, "_created_count", completed.success_count),
        "updated_count": getattr(completed, "_updated_count", 0),
        "skipped_count": completed.skipped_count,
        "error_count": completed.error_count,
        "errors": json.loads(completed.errors_json or "[]"),
        "generated_invites": getattr(completed, "_generated_invites", []),
        "generated_credentials": getattr(completed, "_generated_credentials", []),
    }


@router.get("/bulk/jobs")
def api_list_bulk_jobs(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    rows = (
        db.query(BulkImportJob)
        .filter(BulkImportJob.institution_id == institution.id)
        .order_by(BulkImportJob.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "job_id": j.id,
            "import_type": j.import_type,
            "filename": j.filename,
            "status": j.status,
            "total_rows": j.total_rows,
            "success_count": j.success_count,
            "skipped_count": j.skipped_count,
            "error_count": j.error_count,
            "created_at": j.created_at.isoformat() if j.created_at else None,
            "completed_at": j.completed_at.isoformat() if j.completed_at else None,
        }
        for j in rows
    ]


@router.get("/bulk/jobs/{job_id}")
def api_get_bulk_job(
    job_id: int,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_institution_admin),
):
    job = db.query(BulkImportJob).filter(
        BulkImportJob.id == job_id,
        BulkImportJob.institution_id == institution.id,
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Import job not found.")
    return {
        "job_id": job.id,
        "import_type": job.import_type,
        "filename": job.filename,
        "status": job.status,
        "total_rows": job.total_rows,
        "success_count": job.success_count,
        "skipped_count": job.skipped_count,
        "error_count": job.error_count,
        "errors": json.loads(job.errors_json or "[]"),
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }
