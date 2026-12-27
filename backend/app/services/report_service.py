import io
from typing import Optional
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func
import pandas as pd
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

from app.auth.security import sanitize_csv_cell
from app.database import current_ist_date
from app.models.schema import (
    Institution, InstitutionMembership, MembershipRole, MembershipStatus,
    Student, Class, Subject, ScheduledLecture, LectureStatus,
    AttendanceSession, AttendanceRecord, AttendanceStatus, TimetableEntry, Faculty,
)


def calculate_student_overall_dashboard(
    db: Session,
    student_id: int,
    institution_id: int,
):
    student = (
        db.query(Student)
        .options(joinedload(Student.user))
        .filter(
            Student.id == student_id,
            Student.institution_id == institution_id,
        )
        .first()
    )
    if not student:
        return None

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    threshold = inst.settings.min_attendance_threshold if inst and inst.settings else 75

    timetable_entries = (
        db.query(TimetableEntry)
        .options(
            joinedload(TimetableEntry.subject),
            joinedload(TimetableEntry.faculty).joinedload(Faculty.user),
        )
        .filter(
            TimetableEntry.institution_id == institution_id,
            TimetableEntry.class_id == student.class_id,
        )
        .all()
    )

    subject_meta = {}
    for t in timetable_entries:
        if t.subject_id not in subject_meta and t.subject:
            subject_meta[t.subject_id] = {
                "subject": t.subject,
                "faculty_name": t.faculty.user.full_name if t.faculty and t.faculty.user else "Faculty",
            }

    subject_ids = list(subject_meta.keys())
    conducted_statuses = [
        LectureStatus.COMPLETED.value,
        LectureStatus.ACTIVE.value,
        LectureStatus.CONFIRMED.value,
    ]

    # Single batched query for all conducted lectures in student's class
    conducted_rows = (
        db.query(ScheduledLecture.id, TimetableEntry.subject_id)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .filter(
            ScheduledLecture.institution_id == institution_id,
            TimetableEntry.institution_id == institution_id,
            TimetableEntry.class_id == student.class_id,
            TimetableEntry.subject_id.in_(subject_ids) if subject_ids else False,
            ScheduledLecture.status.in_(conducted_statuses),
        )
        .all()
    ) if subject_ids else []

    lec_to_sub = {lec_id: sub_id for lec_id, sub_id in conducted_rows}
    conducted_per_sub = {}
    for _, sub_id in conducted_rows:
        conducted_per_sub[sub_id] = conducted_per_sub.get(sub_id, 0) + 1

    # Single batched query for present records for this student across those lectures
    present_per_sub = {}
    if lec_to_sub:
        sess_rows = (
            db.query(AttendanceSession.id, AttendanceSession.scheduled_lecture_id)
            .filter(
                AttendanceSession.institution_id == institution_id,
                AttendanceSession.scheduled_lecture_id.in_(list(lec_to_sub.keys())),
            )
            .all()
        )
        sess_to_sub = {s_id: lec_to_sub[l_id] for s_id, l_id in sess_rows if l_id in lec_to_sub}
        if sess_to_sub:
            present_sess_ids = (
                db.query(AttendanceRecord.session_id)
                .filter(
                    AttendanceRecord.institution_id == institution_id,
                    AttendanceRecord.session_id.in_(list(sess_to_sub.keys())),
                    AttendanceRecord.student_id == student_id,
                    AttendanceRecord.status == AttendanceStatus.PRESENT.value,
                )
                .all()
            )
            for (sid,) in present_sess_ids:
                sub_id = sess_to_sub.get(sid)
                if sub_id is not None:
                    present_per_sub[sub_id] = present_per_sub.get(sub_id, 0) + 1

    subject_summaries = []
    total_conducted_all = 0
    total_present_all = 0

    for sub_id, meta in subject_meta.items():
        sub = meta["subject"]
        total_conducted = conducted_per_sub.get(sub_id, 0)
        present_count = present_per_sub.get(sub_id, 0)
        pct = round((present_count / total_conducted * 100), 2) if total_conducted > 0 else 100.0
        total_conducted_all += total_conducted
        total_present_all += present_count
        subject_summaries.append({
            "subject_id": sub.id,
            "subject_code": sub.code,
            "subject_name": sub.name,
            "faculty_name": meta["faculty_name"],
            "present_count": present_count,
            "total_conducted": total_conducted,
            "percentage": pct,
        })

    overall_pct = round((total_present_all / total_conducted_all * 100), 2) if total_conducted_all > 0 else 100.0

    cls = db.query(Class).filter(Class.id == student.class_id, Class.institution_id == institution_id).first()

    # Recent attendance history (paginated latest 25)
    recent_records = (
        db.query(AttendanceRecord, AttendanceSession, ScheduledLecture, Subject)
        .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
        .join(ScheduledLecture, AttendanceSession.scheduled_lecture_id == ScheduledLecture.id)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .join(Subject, TimetableEntry.subject_id == Subject.id)
        .filter(
            AttendanceRecord.institution_id == institution_id,
            AttendanceRecord.student_id == student_id,
        )
        .order_by(AttendanceRecord.timestamp.desc())
        .limit(25)
        .all()
    )
    history = [
        {
            "record_id": rec.id,
            "date": lec.date.isoformat(),
            "subject_code": sub.code,
            "subject_name": sub.name,
            "status": rec.status,
            "source": rec.source,
            "timestamp": rec.timestamp.isoformat() if rec.timestamp else None,
        }
        for rec, _, lec, sub in recent_records
    ]

    return {
        "institution": {
            "id": inst.id if inst else institution_id,
            "name": inst.name if inst else "",
            "slug": inst.slug if inst else "",
            "logo_url": inst.logo_url if inst else None,
            "academic_year": inst.settings.academic_year if inst and inst.settings else "2026-27",
            "min_attendance_threshold": threshold,
        },
        "student": {
            "id": student.id,
            "institution_id": student.institution_id,
            "user_id": student.user_id,
            "enrollment_no": student.enrollment_no,
            "roll_no": student.roll_no,
            "semester": student.semester,
            "branch": student.branch,
            "class_id": student.class_id,
            "class_name": cls.name if cls else "",
            "room_no": cls.room_no if cls else "",
            "name": student.user.full_name,
        },
        "overall_percentage": overall_pct,
        "min_attendance_threshold": threshold,
        "total_conducted": total_conducted_all,
        "total_present": total_present_all,
        "subject_summaries": subject_summaries,
        "recent_history": history,
    }


def get_admin_dashboard_summary(
    db: Session,
    institution_id: int,
    class_id: Optional[int] = None,
):
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    threshold = float(inst.settings.min_attendance_threshold if inst and inst.settings else 75)

    cls = None
    if class_id is not None:
        cls = db.query(Class).filter(
            Class.id == class_id,
            Class.institution_id == institution_id,
        ).first()
    if cls is None:
        cls = (
            db.query(Class)
            .filter(Class.institution_id == institution_id)
            .order_by(Class.id.asc())
            .first()
        )

    students_q = (
        db.query(Student)
        .options(joinedload(Student.user))
        .filter(Student.institution_id == institution_id)
    )
    if cls is not None:
        students_q = students_q.filter(Student.class_id == cls.id)
    students = students_q.order_by(Student.roll_no.asc()).all()

    total_subjects = db.query(func.count(Subject.id)).filter(
        Subject.institution_id == institution_id
    ).scalar() or 0
    total_faculty = db.query(func.count(InstitutionMembership.id)).filter(
        InstitutionMembership.institution_id == institution_id,
        InstitutionMembership.role == MembershipRole.FACULTY.value,
        InstitutionMembership.status == MembershipStatus.ACTIVE.value,
    ).scalar() or 0
    total_classes = db.query(func.count(Class.id)).filter(
        Class.institution_id == institution_id
    ).scalar() or 0

    conducted_statuses = [
        LectureStatus.COMPLETED.value,
        LectureStatus.ACTIVE.value,
        LectureStatus.CONFIRMED.value,
    ]
    conducted_sessions_q = (
        db.query(AttendanceSession.id, TimetableEntry.class_id)
        .join(ScheduledLecture, AttendanceSession.scheduled_lecture_id == ScheduledLecture.id)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .filter(
            AttendanceSession.institution_id == institution_id,
            ScheduledLecture.status.in_(conducted_statuses),
        )
    )
    if cls is not None:
        conducted_sessions_q = conducted_sessions_q.filter(TimetableEntry.class_id == cls.id)
    conducted_sessions = conducted_sessions_q.all()

    total_conducted_q = (
        db.query(ScheduledLecture.id, TimetableEntry.class_id)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .filter(
            ScheduledLecture.institution_id == institution_id,
            ScheduledLecture.status.in_(conducted_statuses),
        )
    )
    if cls is not None:
        total_conducted_q = total_conducted_q.filter(TimetableEntry.class_id == cls.id)
    conducted_lectures_per_class = {}
    for _, cid in total_conducted_q.all():
        conducted_lectures_per_class[cid] = conducted_lectures_per_class.get(cid, 0) + 1

    session_ids = [sid for sid, _ in conducted_sessions]
    present_by_student = {}
    if session_ids:
        rows = (
            db.query(AttendanceRecord.student_id, func.count(AttendanceRecord.id))
            .filter(
                AttendanceRecord.institution_id == institution_id,
                AttendanceRecord.session_id.in_(session_ids),
                AttendanceRecord.status == AttendanceStatus.PRESENT.value,
            )
            .group_by(AttendanceRecord.student_id)
            .all()
        )
        present_by_student = {sid: cnt for sid, cnt in rows}

    class_map = {
        c.id: c
        for c in db.query(Class).filter(Class.institution_id == institution_id).all()
    }

    low_attendance_students = []
    total_class_pct = 0.0
    for st in students:
        conducted = conducted_lectures_per_class.get(st.class_id, 0)
        present = present_by_student.get(st.id, 0)
        pct = round((present / conducted * 100), 2) if conducted > 0 else 100.0
        total_class_pct += pct
        if pct < threshold:
            st_cls = class_map.get(st.class_id)
            dept_val = (st_cls.department if st_cls and st_cls.department else st.branch) or "—"
            course_val = (st_cls.name if st_cls and st_cls.name else st.branch) or "—"
            low_attendance_students.append({
                "id": st.id,
                "roll_no": st.roll_no,
                "enrollment_no": st.enrollment_no,
                "name": st.user.full_name,
                "department": dept_val,
                "course_name": course_val,
                "class_code": st_cls.code if st_cls else "",
                "branch": st.branch,
                "overall_percentage": pct,
                "percentage": pct,
            })

    avg_class_pct = round(total_class_pct / len(students), 2) if students else 0.0

    today = current_ist_date()
    today_lectures = db.query(ScheduledLecture).filter(
        ScheduledLecture.institution_id == institution_id,
        ScheduledLecture.date == today,
    ).all()
    conducted_today = [
        l for l in today_lectures
        if l.status in (LectureStatus.COMPLETED.value, LectureStatus.ACTIVE.value)
    ]

    return {
        "institution_id": institution_id,
        "institution_name": inst.name if inst else "",
        "class_name": cls.name if cls else "No classes configured",
        "semester": cls.semester if cls else "-",
        "room_no": cls.room_no if cls else "-",
        "total_students": len(students),
        "total_faculty": total_faculty,
        "total_classes": total_classes,
        "total_subjects": total_subjects,
        "overall_class_attendance": avg_class_pct,
        "min_attendance_threshold": int(threshold),
        "low_attendance_students": low_attendance_students,
        "today_lectures_count": len(today_lectures),
        "conducted_lectures_count": len(conducted_today),
    }


def generate_excel_attendance_sheet(
    db: Session,
    institution_id: int,
    class_id: Optional[int] = None,
    subject_id: Optional[int] = None,
) -> bytes:
    """
    Generates an Excel attendance workbook scoped strictly to institution_id.
    Uses batched record lookups to avoid N+1 query overhead.
    """
    inst = db.query(Institution).filter(Institution.id == institution_id).first()

    cls_q = db.query(Class).filter(Class.institution_id == institution_id)
    cls = cls_q.filter(Class.id == class_id).first() if class_id else cls_q.order_by(Class.id.asc()).first()

    sub_q = db.query(Subject).filter(Subject.institution_id == institution_id)
    subject = sub_q.filter(Subject.id == subject_id).first() if subject_id else sub_q.order_by(Subject.id.asc()).first()

    resolved_class_id = cls.id if cls else -1
    resolved_subject_id = subject.id if subject else -1

    students = (
        db.query(Student)
        .options(joinedload(Student.user))
        .filter(
            Student.institution_id == institution_id,
            Student.class_id == resolved_class_id,
        )
        .order_by(Student.roll_no)
        .all()
    )

    t_entry = db.query(TimetableEntry).filter(
        TimetableEntry.institution_id == institution_id,
        TimetableEntry.class_id == resolved_class_id,
        TimetableEntry.subject_id == resolved_subject_id,
    ).first()
    faculty_name = t_entry.faculty.user.full_name if t_entry and t_entry.faculty and t_entry.faculty.user else "Assigned Faculty"

    conducted_lectures = (
        db.query(ScheduledLecture)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .filter(
            ScheduledLecture.institution_id == institution_id,
            TimetableEntry.institution_id == institution_id,
            TimetableEntry.class_id == resolved_class_id,
            TimetableEntry.subject_id == resolved_subject_id,
            ScheduledLecture.status.in_([
                LectureStatus.COMPLETED.value,
                LectureStatus.ACTIVE.value,
                LectureStatus.CONFIRMED.value,
            ]),
        )
        .order_by(ScheduledLecture.date)
        .all()
    )

    # Batch load sessions & attendance records
    lec_ids = [l.id for l in conducted_lectures]
    lec_to_sess_id = {}
    present_set = set()
    if lec_ids:
        sessions = db.query(AttendanceSession).filter(
            AttendanceSession.institution_id == institution_id,
            AttendanceSession.scheduled_lecture_id.in_(lec_ids),
        ).all()
        lec_to_sess_id = {s.scheduled_lecture_id: s.id for s in sessions}
        sess_ids = [s.id for s in sessions]
        if sess_ids:
            recs = db.query(AttendanceRecord.session_id, AttendanceRecord.student_id).filter(
                AttendanceRecord.institution_id == institution_id,
                AttendanceRecord.session_id.in_(sess_ids),
                AttendanceRecord.status == AttendanceStatus.PRESENT.value,
            ).all()
            present_set = {(sid, stid) for sid, stid in recs}

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Attendance Sheet"
    ws.views.sheetView[0].showGridLines = True

    font_bold = Font(name="Calibri", size=10, bold=True)
    font_header = Font(name="Calibri", size=9, bold=True)
    font_title = Font(name="Calibri", size=12, bold=True)

    fill_header = PatternFill(start_color="D9E1F2", end_color="D9E1F2", fill_type="solid")
    fill_present = PatternFill(start_color="C6EFCE", end_color="C6EFCE", fill_type="solid")
    fill_absent = PatternFill(start_color="FFC7CE", end_color="FFC7CE", fill_type="solid")

    align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)
    align_left = Alignment(horizontal="left", vertical="center")

    ws.merge_cells("A1:C1")
    ws["A1"] = f"FACULTY NAME: {faculty_name}"
    ws["A1"].font = font_bold

    inst_label = inst.name if inst else "Institution"
    ws["D1"] = f"{inst_label} — LESSON ATTENDANCE SHEET ({cls.name if cls else 'Class'})"
    ws["D1"].font = font_title
    ws["D1"].alignment = align_center

    ws["H1"] = f"ACADEMIC YEAR: {cls.academic_year if cls else '2026-27'}"
    ws["H1"].font = font_bold

    ws["A2"] = "SUBJECT CODE"
    ws["B2"] = subject.code if subject else "N/A"
    ws["C2"] = f"SEM-{cls.semester if cls else 'N/A'}"
    ws["D2"] = "TERM START"
    ws["E2"] = cls.term_start.strftime("%d/%m/%Y") if cls else "-"
    ws["F2"] = "TERM END"
    ws["G2"] = cls.term_end.strftime("%d/%m/%Y") if cls else "-"
    ws["H2"] = "SUBJECT NAME"
    ws["I2"] = subject.name if subject else "N/A"

    for r in range(1, 3):
        for col in range(1, 10):
            ws.cell(row=r, column=col).font = font_bold

    ws["A4"] = "Sr. No."
    ws["B4"] = "ENROLLMENT NO."
    ws["C4"] = "NAME OF STUDENTS"
    ws.cell(row=4, column=1).alignment = align_center
    ws.cell(row=4, column=2).alignment = align_center
    ws.cell(row=4, column=3).alignment = align_left

    col_idx = 4
    lecture_map = {}
    for idx, lec in enumerate(conducted_lectures, start=1):
        cell_date = ws.cell(row=3, column=col_idx)
        cell_date.value = lec.date.strftime("%d-%m-%Y")
        cell_date.font = font_header
        cell_date.alignment = align_center

        cell_lec = ws.cell(row=4, column=col_idx)
        cell_lec.value = f"Lec {idx}"
        cell_lec.font = font_header
        cell_lec.alignment = align_center
        cell_lec.fill = fill_header

        lecture_map[col_idx] = lec.id
        col_idx += 1

    ws.cell(row=4, column=col_idx, value="Total Present").font = font_header
    ws.cell(row=4, column=col_idx).alignment = align_center
    ws.cell(row=4, column=col_idx).fill = fill_header

    ws.cell(row=4, column=col_idx + 1, value="Attendance %").font = font_header
    ws.cell(row=4, column=col_idx + 1).alignment = align_center
    ws.cell(row=4, column=col_idx + 1).fill = fill_header

    current_row = 5
    for idx, student in enumerate(students, start=1):
        ws.cell(row=current_row, column=1, value=idx).alignment = align_center
        ws.cell(row=current_row, column=2, value=sanitize_csv_cell(student.enrollment_no)).alignment = align_center
        ws.cell(row=current_row, column=3, value=sanitize_csv_cell(student.user.full_name)).alignment = align_left

        present_count = 0
        total_conducted = len(conducted_lectures)

        for c_idx, lec_id in lecture_map.items():
            sess_id = lec_to_sess_id.get(lec_id)
            is_present = sess_id is not None and (sess_id, student.id) in present_set
            status_val = "P" if is_present else "A"
            if is_present:
                present_count += 1

            cell = ws.cell(row=current_row, column=c_idx, value=status_val)
            cell.alignment = align_center
            cell.font = font_header
            cell.fill = fill_present if is_present else fill_absent

        pct = round((present_count / total_conducted * 100), 2) if total_conducted > 0 else 100.0
        cell_tp = ws.cell(row=current_row, column=col_idx, value=present_count)
        cell_tp.alignment = align_center
        cell_tp.font = font_bold

        cell_pct = ws.cell(row=current_row, column=col_idx + 1, value=f"{pct}%")
        cell_pct.alignment = align_center
        cell_pct.font = font_bold

        current_row += 1

    for col in ws.columns:
        max_len = max(len(str(cell.value or "")) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = max(max_len + 3, 10)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output.getvalue()


def generate_csv_attendance_sheet(
    db: Session,
    institution_id: int,
    class_id: Optional[int] = None,
    subject_id: Optional[int] = None,
) -> str:
    cls_q = db.query(Class).filter(Class.institution_id == institution_id)
    cls = cls_q.filter(Class.id == class_id).first() if class_id else cls_q.order_by(Class.id.asc()).first()

    sub_q = db.query(Subject).filter(Subject.institution_id == institution_id)
    subject = sub_q.filter(Subject.id == subject_id).first() if subject_id else sub_q.order_by(Subject.id.asc()).first()

    resolved_class_id = cls.id if cls else -1
    resolved_subject_id = subject.id if subject else -1

    students = (
        db.query(Student)
        .options(joinedload(Student.user))
        .filter(
            Student.institution_id == institution_id,
            Student.class_id == resolved_class_id,
        )
        .order_by(Student.roll_no)
        .all()
    )
    conducted_lectures = (
        db.query(ScheduledLecture)
        .join(TimetableEntry, ScheduledLecture.timetable_id == TimetableEntry.id)
        .filter(
            ScheduledLecture.institution_id == institution_id,
            TimetableEntry.institution_id == institution_id,
            TimetableEntry.class_id == resolved_class_id,
            TimetableEntry.subject_id == resolved_subject_id,
            ScheduledLecture.status.in_([
                LectureStatus.COMPLETED.value,
                LectureStatus.ACTIVE.value,
                LectureStatus.CONFIRMED.value,
            ]),
        )
        .order_by(ScheduledLecture.date)
        .all()
    )

    lec_ids = [l.id for l in conducted_lectures]
    lec_to_sess_id = {}
    present_set = set()
    if lec_ids:
        sessions = db.query(AttendanceSession).filter(
            AttendanceSession.institution_id == institution_id,
            AttendanceSession.scheduled_lecture_id.in_(lec_ids),
        ).all()
        lec_to_sess_id = {s.scheduled_lecture_id: s.id for s in sessions}
        sess_ids = [s.id for s in sessions]
        if sess_ids:
            recs = db.query(AttendanceRecord.session_id, AttendanceRecord.student_id).filter(
                AttendanceRecord.institution_id == institution_id,
                AttendanceRecord.session_id.in_(sess_ids),
                AttendanceRecord.status == AttendanceStatus.PRESENT.value,
            ).all()
            present_set = {(sid, stid) for sid, stid in recs}

    headers = ["Sr No", "Enrollment No", "Student Name"]
    for idx, lec in enumerate(conducted_lectures, start=1):
        headers.append(f"Lec {idx} ({lec.date.strftime('%d/%m')})")
    headers.extend(["Total Present", "Total Conducted", "Attendance %"])

    rows = []
    for idx, student in enumerate(students, start=1):
        row = [idx, sanitize_csv_cell(student.enrollment_no), sanitize_csv_cell(student.user.full_name)]
        present_count = 0
        total_conducted = len(conducted_lectures)

        for lec in conducted_lectures:
            sess_id = lec_to_sess_id.get(lec.id)
            if sess_id is not None and (sess_id, student.id) in present_set:
                row.append("P")
                present_count += 1
            else:
                row.append("A")

        pct = round((present_count / total_conducted * 100), 2) if total_conducted > 0 else 100.0
        row.extend([present_count, total_conducted, f"{pct}%"])
        rows.append(row)

    df = pd.DataFrame(rows, columns=headers)
    return df.to_csv(index=False)
