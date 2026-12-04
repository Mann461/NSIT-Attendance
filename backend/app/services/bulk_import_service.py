import csv
import hashlib
import io
import json
import re
from typing import Optional, Dict, Any, List
import pandas as pd
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.database import SessionLocal, set_tenant_context, clear_tenant_context, utc_now
from app.models.schema import (
    BulkImportJob, BulkImportStatus, Class, Student, Faculty,
    InstitutionMembership, MembershipStatus, InstitutionInvite, InviteStatus,
    User, AuditLog,
)
from app.services.onboarding_service import create_institution_invite

EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$")


def _parse_table_bytes(file_bytes: bytes, filename: str) -> List[Dict[str, Any]]:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        text = file_bytes.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(status_code=400, detail="CSV file has no header row.")
        return [dict(row) for row in reader]
    elif lower.endswith(".xlsx") or lower.endswith(".xls"):
        try:
            df = pd.read_excel(io.BytesIO(file_bytes), dtype=str).fillna("")
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Unable to parse Excel file: {exc}")
        return df.to_dict(orient="records")
    else:
        raise HTTPException(status_code=400, detail="Unsupported file format. Upload .csv or .xlsx.")


def _normalize_row(raw_row: Dict[str, Any], column_mapping: Optional[Dict[str, str]]) -> Dict[str, str]:
    normalized = {}
    if column_mapping:
        for target_field, source_col in column_mapping.items():
            val = raw_row.get(source_col, "")
            normalized[target_field.strip().lower()] = str(val).strip()
    for k, v in raw_row.items():
        if k is None:
            continue
        ck = str(k).strip().lower().replace(" ", "_")
        normalized.setdefault(ck, str(v or "").strip())
    return normalized


def preview_bulk_import(
    db: Session,
    institution_id: int,
    import_type: str,
    file_bytes: bytes,
    filename: str,
    column_mapping: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    itype = (import_type or "").strip().upper()
    if itype not in ("STUDENT", "FACULTY"):
        raise HTTPException(status_code=400, detail="import_type must be STUDENT or FACULTY.")

    raw_rows = _parse_table_bytes(file_bytes, filename)
    if not raw_rows:
        raise HTTPException(status_code=400, detail="Uploaded file contains no data rows.")

    classes = db.query(Class).filter(Class.institution_id == institution_id).all()
    class_by_code = {c.code.strip().lower(): c for c in classes}
    class_by_id = {c.id: c for c in classes}

    existing_enrollments = {
        row[0].strip().lower()
        for row in db.query(Student.enrollment_no).filter(Student.institution_id == institution_id).all()
    }
    existing_emp_codes = {
        row[0].strip().lower()
        for row in db.query(Faculty.employee_code).filter(Faculty.institution_id == institution_id).all()
    }
    existing_member_emails = {
        row[0].strip().lower()
        for row in (
            db.query(User.email)
            .join(InstitutionMembership, InstitutionMembership.user_id == User.id)
            .filter(
                InstitutionMembership.institution_id == institution_id,
                InstitutionMembership.status == MembershipStatus.ACTIVE.value,
            )
            .all()
        )
    }

    seen_emails = set()
    seen_ids = set()
    preview_rows = []
    errors = []
    valid_count = 0
    duplicate_count = 0

    for idx, raw in enumerate(raw_rows, start=2):
        row = _normalize_row(raw, column_mapping)
        email = row.get("email", "").strip().lower()
        full_name = row.get("full_name") or row.get("name") or ""
        row_errors = []

        if not email or not EMAIL_RE.match(email):
            row_errors.append("Invalid or missing email")
        if not full_name:
            row_errors.append("Missing full_name")
        if email in seen_emails:
            row_errors.append("Duplicate email in uploaded file")
            duplicate_count += 1
        elif email in existing_member_emails:
            row_errors.append("Email already belongs to an active member")
            duplicate_count += 1

        meta: Dict[str, Any] = {}
        if itype == "STUDENT":
            enroll = row.get("enrollment_no") or row.get("enrollment") or ""
            roll_no = row.get("roll_no") or row.get("roll") or ""
            class_code = row.get("class_code") or ""
            class_id_raw = row.get("class_id") or ""
            semester = row.get("semester") or "I"
            branch = row.get("branch") or "General"

            if not enroll:
                row_errors.append("Missing enrollment_no")
            elif enroll.lower() in seen_ids or enroll.lower() in existing_enrollments:
                row_errors.append(f"Duplicate enrollment_no: {enroll}")
                duplicate_count += 1

            resolved_cls = None
            if class_id_raw and class_id_raw.isdigit():
                resolved_cls = class_by_id.get(int(class_id_raw))
            elif class_code:
                resolved_cls = class_by_code.get(class_code.lower())
            elif len(classes) == 1:
                resolved_cls = classes[0]

            if not resolved_cls:
                row_errors.append("Invalid or missing class_code/class_id")

            meta = {
                "enrollment_no": enroll,
                "roll_no": roll_no or enroll[-3:],
                "class_id": resolved_cls.id if resolved_cls else None,
                "class_code": resolved_cls.code if resolved_cls else class_code,
                "semester": semester,
                "branch": branch,
            }
            if enroll:
                seen_ids.add(enroll.lower())
        else:
            emp_code = row.get("employee_code") or row.get("emp_code") or ""
            dept = row.get("department") or ""
            abbrev = row.get("abbreviation") or ""
            if not emp_code:
                row_errors.append("Missing employee_code")
            elif emp_code.lower() in seen_ids or emp_code.lower() in existing_emp_codes:
                row_errors.append(f"Duplicate employee_code: {emp_code}")
                duplicate_count += 1
            if not dept:
                row_errors.append("Missing department")
            meta = {
                "employee_code": emp_code,
                "department": dept,
                "abbreviation": abbrev or None,
            }
            if emp_code:
                seen_ids.add(emp_code.lower())

        if email:
            seen_emails.add(email)

        is_valid = len(row_errors) == 0
        if is_valid:
            valid_count += 1
        else:
            errors.append({"row_number": idx, "email": email, "errors": row_errors})

        preview_rows.append({
            "row_number": idx,
            "email": email,
            "full_name": full_name,
            "role": itype,
            "metadata": meta,
            "valid": is_valid,
            "errors": row_errors,
        })

    return {
        "import_type": itype,
        "filename": filename,
        "file_hash": hashlib.sha256(file_bytes).hexdigest(),
        "total_rows": len(raw_rows),
        "valid_count": valid_count,
        "error_count": len(errors),
        "duplicate_count": duplicate_count,
        "preview_rows": preview_rows[:100],
        "errors": errors,
    }


def execute_bulk_import_job(
    db: Session,
    job_id: int,
    institution_id: int,
    uploaded_by_user_id: int,
    import_type: str,
    file_bytes: bytes,
    filename: str,
    column_mapping: Optional[Dict[str, str]] = None,
) -> BulkImportJob:
    set_tenant_context(db, institution_id, is_platform_admin=False)
    job = db.query(BulkImportJob).filter(
        BulkImportJob.id == job_id,
        BulkImportJob.institution_id == institution_id,
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Import job not found")

    job.status = BulkImportStatus.PROCESSING.value
    db.commit()

    preview = preview_bulk_import(db, institution_id, import_type, file_bytes, filename, column_mapping)
    success_count = 0
    skipped_count = 0
    row_errors = list(preview["errors"])

    for item in preview["preview_rows"] if len(preview["preview_rows"]) == preview["total_rows"] else _revalidate_all(db, institution_id, import_type, file_bytes, filename, column_mapping):
        if not item["valid"]:
            skipped_count += 1
            continue
        try:
            create_institution_invite(
                db=db,
                institution_id=institution_id,
                email=item["email"],
                role=import_type,
                invited_by_user_id=uploaded_by_user_id,
                full_name=item["full_name"],
                metadata=item["metadata"],
                bypass_rate_limit=True,
            )
            success_count += 1
        except HTTPException as exc:
            skipped_count += 1
            row_errors.append({
                "row_number": item["row_number"],
                "email": item["email"],
                "errors": [exc.detail],
            })

    job.status = BulkImportStatus.COMPLETED.value
    job.total_rows = preview["total_rows"]
    job.success_count = success_count
    job.skipped_count = skipped_count
    job.error_count = len(row_errors)
    job.errors_json = json.dumps(row_errors)
    job.completed_at = utc_now()

    db.add(AuditLog(
        institution_id=institution_id,
        user_id=uploaded_by_user_id,
        action="BULK_IMPORT_COMPLETED",
        entity="BulkImportJob",
        entity_id=str(job.id),
        details=f"{import_type} bulk import ({filename}): {success_count} invited, {skipped_count} skipped/errors",
    ))
    db.commit()
    db.refresh(job)
    return job


def _revalidate_all(db, institution_id, import_type, file_bytes, filename, column_mapping):
    # Re-run preview without truncating preview_rows when >100 rows
    raw_rows = _parse_table_bytes(file_bytes, filename)
    preview = preview_bulk_import(db, institution_id, import_type, file_bytes, filename, column_mapping)
    if len(raw_rows) <= 100:
        return preview["preview_rows"]
    # Process remaining rows beyond 100 cleanly
    error_by_row = {e["row_number"]: e["errors"] for e in preview["errors"]}
    classes = db.query(Class).filter(Class.institution_id == institution_id).all()
    class_by_code = {c.code.strip().lower(): c for c in classes}
    class_by_id = {c.id: c for c in classes}
    all_items = []
    for idx, raw in enumerate(raw_rows, start=2):
        row = _normalize_row(raw, column_mapping)
        email = row.get("email", "").strip().lower()
        full_name = row.get("full_name") or row.get("name") or ""
        errs = error_by_row.get(idx, [])
        if import_type == "STUDENT":
            enroll = row.get("enrollment_no") or row.get("enrollment") or ""
            class_code = row.get("class_code") or ""
            class_id_raw = row.get("class_id") or ""
            resolved_cls = class_by_id.get(int(class_id_raw)) if class_id_raw.isdigit() else class_by_code.get(class_code.lower())
            if not resolved_cls and len(classes) == 1:
                resolved_cls = classes[0]
            meta = {
                "enrollment_no": enroll,
                "roll_no": row.get("roll_no") or enroll[-3:],
                "class_id": resolved_cls.id if resolved_cls else None,
                "class_code": resolved_cls.code if resolved_cls else class_code,
                "semester": row.get("semester") or "I",
                "branch": row.get("branch") or "General",
            }
        else:
            meta = {
                "employee_code": row.get("employee_code") or row.get("emp_code") or "",
                "department": row.get("department") or "",
                "abbreviation": row.get("abbreviation") or None,
            }
        all_items.append({
            "row_number": idx,
            "email": email,
            "full_name": full_name,
            "role": import_type,
            "metadata": meta,
            "valid": len(errs) == 0,
            "errors": errs,
        })
    return all_items


def run_bulk_import_background(
    job_id: int,
    institution_id: int,
    uploaded_by_user_id: int,
    import_type: str,
    file_bytes: bytes,
    filename: str,
    column_mapping: Optional[Dict[str, str]] = None,
):
    db = SessionLocal()
    try:
        execute_bulk_import_job(
            db, job_id, institution_id, uploaded_by_user_id,
            import_type, file_bytes, filename, column_mapping,
        )
    except Exception as exc:
        job = db.query(BulkImportJob).filter(BulkImportJob.id == job_id).first()
        if job:
            job.status = BulkImportStatus.FAILED.value
            job.errors_json = json.dumps([{"errors": [str(exc)]}])
            job.completed_at = utc_now()
            db.commit()
    finally:
        clear_tenant_context(db)
        db.close()
