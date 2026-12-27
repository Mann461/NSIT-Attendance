import datetime
from typing import Optional
from sqlalchemy.orm import Session
from app.models.schema import (
    TimetableEntry, ScheduledLecture, LectureStatus, Class, Faculty,
)
from app.services.attendance_service import auto_close_expired_session_sync


def get_today_schedule(
    db: Session,
    target_date: datetime.date,
    institution_id: int,
    class_id: Optional[int] = None,
    faculty_id: Optional[int] = None,
):
    """
    Retrieves or creates scheduled lecture instances for target_date
    scoped strictly to institution_id (and optionally class_id or faculty_id).
    """
    day_of_week = target_date.weekday()

    query = db.query(TimetableEntry).filter(
        TimetableEntry.institution_id == institution_id,
        TimetableEntry.day_of_week == day_of_week,
        TimetableEntry.effective_from <= target_date,
        TimetableEntry.effective_until >= target_date,
    )

    if class_id is not None:
        query = query.filter(TimetableEntry.class_id == class_id)
    if faculty_id is not None:
        # Show faculty only their own registered lectures across all classes/semesters
        query = query.filter(TimetableEntry.faculty_id == faculty_id)
    elif class_id is None:
        first_cls = (
            db.query(Class)
            .filter(Class.institution_id == institution_id)
            .order_by(Class.id.asc())
            .first()
        )
        if first_cls:
            query = query.filter(TimetableEntry.class_id == first_cls.id)

    entries = query.order_by(TimetableEntry.start_time).all()

    result = []
    for entry in entries:
        lecture = db.query(ScheduledLecture).filter(
            ScheduledLecture.institution_id == institution_id,
            ScheduledLecture.timetable_id == entry.id,
            ScheduledLecture.date == target_date,
        ).first()

        if not lecture:
            lecture = ScheduledLecture(
                institution_id=institution_id,
                timetable_id=entry.id,
                date=target_date,
                scheduled_start=entry.start_time,
                scheduled_end=entry.end_time,
                lecture_number=1,
                status=LectureStatus.SCHEDULED.value,
            )
            db.add(lecture)
            db.commit()
            db.refresh(lecture)

        active_token = None
        session_stat = None
        opened_at_str = None
        duration_mins = None
        if lecture.attendance_session:
            auto_close_expired_session_sync(db, lecture.attendance_session)
            active_token = lecture.attendance_session.token
            session_stat = lecture.attendance_session.status
            opened_at_str = (
                lecture.attendance_session.opened_at.isoformat()
                if lecture.attendance_session.opened_at
                else None
            )
            duration_mins = lecture.attendance_session.duration_minutes

        result.append({
            "id": lecture.id,
            "institution_id": institution_id,
            "class_id": entry.class_id,
            "class_name": entry.class_obj.name if entry.class_obj else "",
            "class_code": entry.class_obj.code if entry.class_obj else "",
            "semester": entry.class_obj.semester if entry.class_obj else "",
            "timetable_id": entry.id,
            "date": lecture.date.isoformat(),
            "scheduled_start": lecture.scheduled_start.strftime("%H:%M"),
            "scheduled_end": lecture.scheduled_end.strftime("%H:%M"),
            "lecture_number": lecture.lecture_number,
            "status": lecture.status,
            "cancel_reason": lecture.cancel_reason,
            "rescheduled_date": lecture.rescheduled_date.isoformat() if lecture.rescheduled_date else None,
            "rescheduled_start": lecture.rescheduled_start.strftime("%H:%M") if lecture.rescheduled_start else None,
            "rescheduled_end": lecture.rescheduled_end.strftime("%H:%M") if lecture.rescheduled_end else None,
            "subject_code": entry.subject.code,
            "subject_name": entry.subject.name,
            "faculty_name": entry.faculty.user.full_name,
            "faculty_abbrev": entry.faculty.abbreviation,
            "room": entry.room,
            "active_session_token": active_token,
            "session_status": session_stat,
            "opened_at": opened_at_str,
            "duration_minutes": duration_mins,
            "is_mine": (faculty_id is not None and entry.faculty_id == faculty_id),
        })

    return result
