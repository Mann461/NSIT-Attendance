import csv
import datetime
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
    BulkImportJob, BulkImportStatus, Class, Student, Faculty, Subject,
    TimetableEntry, InstitutionMembership, MembershipStatus, InstitutionInvite,
    InviteStatus, InstitutionSettings, User, AuditLog,
)
from app.services.onboarding_service import create_institution_invite, create_direct_account

DAY_NAME_MAP = {
    "0": 0, "mon": 0, "monday": 0,
    "1": 1, "tue": 1, "tues": 1, "tuesday": 1,
    "2": 2, "wed": 2, "wednesday": 2,
    "3": 3, "thu": 3, "thur": 3, "thurs": 3, "thursday": 3,
    "4": 4, "fri": 4, "friday": 4,
    "5": 5, "sat": 5, "saturday": 5,
    "6": 6, "sun": 6, "sunday": 6,
}


def _parse_day_of_week(raw_val: str) -> Optional[int]:
    key = (raw_val or "").strip().lower()
    if key in DAY_NAME_MAP:
        return DAY_NAME_MAP[key]
    return None


def _parse_time_hhmm(raw_val: str) -> Optional[datetime.time]:
    s = (raw_val or "").strip()
    if not s:
        return None
    for fmt in ("%H:%M", "%H:%M:%S"):
        try:
            return datetime.datetime.strptime(s, fmt).time()
        except ValueError:
            continue
    return None


def _parse_date_opt(raw_val: str) -> Optional[datetime.date]:
    s = (raw_val or "").strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None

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
    max_preview_rows: Optional[int] = 100,
) -> Dict[str, Any]:
    itype = (import_type or "").strip().upper()
    if itype not in ("STUDENT", "FACULTY", "TIMETABLE"):
        raise HTTPException(status_code=400, detail="import_type must be STUDENT, FACULTY, or TIMETABLE.")

    raw_rows = _parse_table_bytes(file_bytes, filename)
    if not raw_rows:
        raise HTTPException(status_code=400, detail="Uploaded file contains no data rows.")

    classes = db.query(Class).filter(Class.institution_id == institution_id).all()
    class_by_code = {c.code.strip().lower(): c for c in classes}
    class_by_id = {c.id: c for c in classes}

    subjects = db.query(Subject).filter(Subject.institution_id == institution_id).all()
    subject_by_code = {s.code.strip().lower(): s for s in subjects}

    faculties = db.query(Faculty).filter(Faculty.institution_id == institution_id).all()
    faculty_by_code = {f.employee_code.strip().lower(): f for f in faculties}
    faculty_by_abbrev = {
        f.abbreviation.strip().lower(): f
        for f in faculties
        if f.abbreviation and f.abbreviation.strip()
    }

    pending_fac_codes = set()
    if itype == "TIMETABLE":
        for inv in (
            db.query(InstitutionInvite)
            .filter(
                InstitutionInvite.institution_id == institution_id,
                InstitutionInvite.role == "FACULTY",
                InstitutionInvite.status == InviteStatus.PENDING.value,
            )
            .all()
        ):
            if inv.metadata_json:
                try:
                    m = json.loads(inv.metadata_json)
                    if m.get("employee_code"):
                        pending_fac_codes.add(str(m["employee_code"]).strip().lower())
                    if m.get("abbreviation"):
                        pending_fac_codes.add(str(m["abbreviation"]).strip().lower())
                except Exception:
                    pass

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
    auto_create_classes = set()
    preview_rows = []
    errors = []
    valid_count = 0
    duplicate_count = 0

    for idx, raw in enumerate(raw_rows, start=2):
        row = _normalize_row(raw, column_mapping)
        row_errors = []
        meta: Dict[str, Any] = {}

        if itype == "TIMETABLE":
            raw_day = row.get("day_of_week") or row.get("day") or row.get("day_name") or ""
            day_val = _parse_day_of_week(raw_day)
            if day_val is None:
                row_errors.append(f"Invalid day_of_week: {raw_day or 'missing'}")

            st_str = row.get("start_time") or ""
            et_str = row.get("end_time") or ""
            st_time = _parse_time_hhmm(st_str)
            et_time = _parse_time_hhmm(et_str)
            if not st_time or not et_time:
                row_errors.append("Invalid or missing start_time/end_time (use HH:MM)")
            elif st_time >= et_time:
                row_errors.append("start_time must be earlier than end_time")

            sub_code = (row.get("subject_code") or row.get("subject") or "").strip()
            sub_name = (row.get("subject_name") or "").strip()
            resolved_sub = subject_by_code.get(sub_code.lower()) if sub_code else None
            if not sub_code:
                row_errors.append("Missing subject_code")
            elif not resolved_sub and not sub_name:
                row_errors.append(f"Unknown subject_code '{sub_code}' (create subject first or include subject_name column)")

            fac_key = (
                row.get("faculty_employee_code")
                or row.get("faculty_code")
                or row.get("employee_code")
                or row.get("abbreviation")
                or ""
            ).strip()
            resolved_fac = (
                faculty_by_code.get(fac_key.lower()) or faculty_by_abbrev.get(fac_key.lower())
                if fac_key
                else None
            )
            if not fac_key:
                row_errors.append("Missing faculty_employee_code")
            elif not resolved_fac:
                if fac_key.lower() in pending_fac_codes:
                    row_errors.append(
                        f"Faculty '{fac_key}' still has a PENDING invite — share their /invite activation link first"
                    )
                else:
                    row_errors.append(f"Unknown faculty_employee_code: {fac_key}")

            class_code = (row.get("class_code") or "").strip()
            class_id_raw = (row.get("class_id") or "").strip()
            resolved_cls = None
            auto_create_cls = False
            if class_id_raw and class_id_raw.isdigit():
                resolved_cls = class_by_id.get(int(class_id_raw))
                if not resolved_cls:
                    row_errors.append(f"Invalid class_id: {class_id_raw}")
            elif class_code:
                resolved_cls = class_by_code.get(class_code.lower())
                if not resolved_cls:
                    auto_create_cls = True
                    auto_create_classes.add(class_code)
            elif len(classes) == 1:
                resolved_cls = classes[0]
            else:
                row_errors.append("Invalid or missing class_code/class_id")

            room = (row.get("room") or (resolved_cls.room_no if resolved_cls else "TBD")).strip()
            if not room:
                row_errors.append("Missing room")

            eff_from = _parse_date_opt(row.get("effective_from") or "") or (
                resolved_cls.term_start if resolved_cls else datetime.date.today()
            )
            eff_until = _parse_date_opt(row.get("effective_until") or "") or (
                resolved_cls.term_end if resolved_cls else datetime.date.today() + datetime.timedelta(days=180)
            )
            credits_raw = (row.get("credits") or "3").strip()
            credits_val = int(credits_raw) if credits_raw.isdigit() else 3
            stype_raw = (row.get("subject_type") or "THEORY").strip().upper()
            stype_val = stype_raw if stype_raw in ("THEORY", "LAB", "LABORATORY") else "THEORY"
            if stype_val == "LAB":
                stype_val = "LABORATORY"

            email = f"{sub_code or 'SUB'}@day{day_val if day_val is not None else '?'}-{st_str}"
            full_name = sub_name or (resolved_sub.name if resolved_sub else sub_code)
            meta = {
                "class_id": resolved_cls.id if resolved_cls else None,
                "class_code": resolved_cls.code if resolved_cls else class_code,
                "auto_create_class": auto_create_cls,
                "subject_id": resolved_sub.id if resolved_sub else None,
                "subject_code": sub_code,
                "subject_name": full_name,
                "credits": credits_val,
                "subject_type": stype_val,
                "faculty_id": resolved_fac.id if resolved_fac else None,
                "faculty_code": fac_key,
                "day_of_week": day_val,
                "start_time": st_time.strftime("%H:%M") if st_time else st_str,
                "end_time": et_time.strftime("%H:%M") if et_time else et_str,
                "room": room,
                "effective_from": eff_from.isoformat(),
                "effective_until": eff_until.isoformat(),
            }
        else:
            email = row.get("email", "").strip().lower()
            full_name = row.get("full_name") or row.get("name") or ""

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

            if itype == "STUDENT":
                enroll = row.get("enrollment_no") or row.get("enrollment") or ""
                roll_no = row.get("roll_no") or row.get("roll") or ""
                class_code = (row.get("class_code") or "").strip()
                class_id_raw = (row.get("class_id") or "").strip()
                semester = row.get("semester") or "I"
                branch = row.get("branch") or "General"

                if not enroll:
                    row_errors.append("Missing enrollment_no")
                elif enroll.lower() in seen_ids or enroll.lower() in existing_enrollments:
                    row_errors.append(f"Duplicate enrollment_no: {enroll}")
                    duplicate_count += 1

                resolved_cls = None
                auto_create_cls = False
                if class_id_raw and class_id_raw.isdigit():
                    resolved_cls = class_by_id.get(int(class_id_raw))
                    if not resolved_cls:
                        row_errors.append(f"Invalid class_id: {class_id_raw}")
                elif class_code:
                    resolved_cls = class_by_code.get(class_code.lower())
                    if not resolved_cls:
                        auto_create_cls = True
                        auto_create_classes.add(class_code)
                elif len(classes) == 1:
                    resolved_cls = classes[0]
                else:
                    row_errors.append("Invalid or missing class_code/class_id")

                meta = {
                    "enrollment_no": enroll,
                    "roll_no": roll_no or enroll[-3:],
                    "class_id": resolved_cls.id if resolved_cls else None,
                    "class_code": resolved_cls.code if resolved_cls else class_code,
                    "auto_create_class": auto_create_cls,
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
        "auto_create_classes": sorted(auto_create_classes),
        "preview_rows": preview_rows[:max_preview_rows] if max_preview_rows is not None else preview_rows,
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
    onboarding_mode: str = "invite",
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

    preview = preview_bulk_import(
        db, institution_id, import_type, file_bytes, filename, column_mapping, max_preview_rows=None
    )
    success_count = 0
    skipped_count = 0
    row_errors = list(preview["errors"])
    generated_invites: List[Dict[str, Any]] = []
    generated_credentials: List[Dict[str, Any]] = []
    mode = (onboarding_mode or "invite").strip().lower()
    itype = preview["import_type"]

    subject_cache: Dict[str, Subject] = {}
    if itype == "TIMETABLE":
        for s in db.query(Subject).filter(Subject.institution_id == institution_id).all():
            subject_cache[s.code.strip().lower()] = s

    class_cache: Dict[str, Class] = {}
    for c in db.query(Class).filter(Class.institution_id == institution_id).all():
        class_cache[c.code.strip().lower()] = c

    inst_settings = db.query(InstitutionSettings).filter(
        InstitutionSettings.institution_id == institution_id
    ).first()
    default_acad_year = inst_settings.academic_year if inst_settings else "2026-27"
    today = datetime.date.today()
    default_term_start = datetime.date(today.year, 7, 1) if today.month >= 7 else datetime.date(today.year, 1, 1)
    default_term_end = default_term_start + datetime.timedelta(days=364)

    def _ensure_class_for_row(m: Dict[str, Any]) -> Optional[int]:
        if m.get("class_id"):
            return int(m["class_id"])
        raw_code = (m.get("class_code") or "").strip()
        if not raw_code:
            return None
        cached = class_cache.get(raw_code.lower())
        if cached:
            m["class_id"] = cached.id
            return cached.id
        cls_name = (m.get("branch") or raw_code).strip() or raw_code
        term_s = (
            datetime.date.fromisoformat(m["effective_from"])
            if m.get("effective_from")
            else default_term_start
        )
        term_e = (
            datetime.date.fromisoformat(m["effective_until"])
            if m.get("effective_until")
            else max(default_term_end, term_s + datetime.timedelta(days=180))
        )
        new_cls = Class(
            institution_id=institution_id,
            code=raw_code,
            name=cls_name,
            department=m.get("branch") or None,
            semester=(m.get("semester") or "I").strip(),
            room_no=(m.get("room") or "TBD").strip() or "TBD",
            academic_year=default_acad_year,
            term_start=term_s,
            term_end=term_e,
        )
        db.add(new_cls)
        db.flush()
        class_cache[raw_code.lower()] = new_cls
        m["class_id"] = new_cls.id
        return new_cls.id

    for item in preview["preview_rows"]:
        if not item["valid"]:
            skipped_count += 1
            continue
        if itype == "TIMETABLE":
            m = item["metadata"]
            _ensure_class_for_row(m)
            sub_code = (m.get("subject_code") or "").strip()
            sub = subject_cache.get(sub_code.lower())
            if not sub:
                sub = Subject(
                    institution_id=institution_id,
                    code=sub_code,
                    name=m.get("subject_name") or sub_code,
                    credits=int(m.get("credits") or 3),
                    subject_type=m.get("subject_type") or "THEORY",
                )
                db.add(sub)
                db.flush()
                subject_cache[sub_code.lower()] = sub

            st_t = _parse_time_hhmm(m["start_time"])
            et_t = _parse_time_hhmm(m["end_time"])
            existing_slot = db.query(TimetableEntry).filter(
                TimetableEntry.institution_id == institution_id,
                TimetableEntry.class_id == m["class_id"],
                TimetableEntry.subject_id == sub.id,
                TimetableEntry.day_of_week == int(m["day_of_week"]),
                TimetableEntry.start_time == st_t,
            ).first()
            if existing_slot:
                skipped_count += 1
                continue

            db.add(TimetableEntry(
                institution_id=institution_id,
                class_id=m["class_id"],
                subject_id=sub.id,
                faculty_id=m["faculty_id"],
                day_of_week=int(m["day_of_week"]),
                start_time=st_t,
                end_time=et_t,
                room=m["room"],
                effective_from=datetime.date.fromisoformat(m["effective_from"]),
                effective_until=datetime.date.fromisoformat(m["effective_until"]),
            ))
            db.flush()
            success_count += 1
        else:
            try:
                if itype == "STUDENT":
                    _ensure_class_for_row(item["metadata"])
                if mode == "direct":
                    acct = create_direct_account(
                        db=db,
                        institution_id=institution_id,
                        email=item["email"],
                        full_name=item["full_name"],
                        role=itype,
                        created_by_user_id=uploaded_by_user_id,
                        metadata=item["metadata"],
                    )
                    generated_credentials.append({
                        "user_id": acct["user_id"],
                        "email": acct["email"],
                        "full_name": acct["full_name"],
                        "role": acct["role"],
                        "enrollment_no": item["metadata"].get("enrollment_no"),
                        "employee_code": item["metadata"].get("employee_code"),
                        "is_new_account": acct["is_new_account"],
                        "must_change_password": acct["must_change_password"],
                        "temporary_password": acct["temporary_password"],
                    })
                    success_count += 1
                else:
                    inv = create_institution_invite(
                        db=db,
                        institution_id=institution_id,
                        email=item["email"],
                        role=itype,
                        invited_by_user_id=uploaded_by_user_id,
                        full_name=item["full_name"],
                        metadata=item["metadata"],
                        bypass_rate_limit=True,
                    )
                    generated_invites.append({
                        "email": inv["email"],
                        "full_name": inv.get("full_name"),
                        "role": inv["role"],
                        "invite_token": inv["invite_token"],
                        "expires_at": inv["expires_at"],
                    })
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

    action_word = "imported" if itype == "TIMETABLE" else ("created" if mode == "direct" else "invited")
    db.add(AuditLog(
        institution_id=institution_id,
        user_id=uploaded_by_user_id,
        action="BULK_IMPORT_COMPLETED",
        entity="BulkImportJob",
        entity_id=str(job.id),
        details=f"{itype} bulk import ({filename}): {success_count} {action_word}, {skipped_count} skipped/errors",
    ))
    db.commit()
    db.refresh(job)
    job._generated_invites = generated_invites
    job._generated_credentials = generated_credentials
    return job


def run_bulk_import_background(
    job_id: int,
    institution_id: int,
    uploaded_by_user_id: int,
    import_type: str,
    file_bytes: bytes,
    filename: str,
    column_mapping: Optional[Dict[str, str]] = None,
    onboarding_mode: str = "invite",
):
    db = SessionLocal()
    try:
        execute_bulk_import_job(
            db, job_id, institution_id, uploaded_by_user_id,
            import_type, file_bytes, filename, column_mapping,
            onboarding_mode=onboarding_mode,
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
