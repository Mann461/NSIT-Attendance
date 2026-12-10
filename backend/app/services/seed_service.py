import datetime
import os
from sqlalchemy.orm import Session
from app.database import Base, engine, set_tenant_context, clear_tenant_context
from app.models.schema import (
    Institution, InstitutionSettings, InstitutionStatus, InstitutionType,
    InstitutionMembership, MembershipRole, MembershipStatus,
    InstitutionInvite, UsageMetrics, BulkImportJob, UserSession,
    User, UserRole, Class, Student, Faculty, Subject, SubjectType,
    TimetableEntry, ScheduledLecture, AttendanceSession, SessionPresenceWindow,
    AttendanceRecord, Device, DeviceResetLog, AuditLog,
)
from app.auth.security import hash_password

STUDENT_SEED_DATA = [
    ("251943004001", "001", "Dhrumil Nandanvar"),
    ("251943004002", "002", "Tanishq Singh Tomar"),
    ("251943004003", "003", "Aikya Bhanu Prakash"),
    ("251943004004", "004", "Drashti Jayshukhbhai Budheliya"),
    ("251943004005", "005", "Sudisht Kumar Jha"),
    ("251943004006", "006", "Anjali Semwal"),
    ("251943004007", "007", "Manvendrasinh Virendrasinh Parmar"),
    ("251943004008", "008", "Tanmay Janardan Das"),
    ("251943004009", "009", "Angelina Ann"),
    ("251943004010", "010", "Kriti Chettri"),
    ("251943004011", "011", "Murali Revathi"),
    ("251943004012", "012", "Singh Anant Hemantraj"),
    ("251943004013", "013", "Anjali Gupta"),
    ("251943004014", "014", "Mann Sanjaykumar Thakkar"),
    ("251943004015", "015", "Tarun Gupta"),
    ("251943004016", "016", "Hardik Mishra"),
    ("251943004017", "017", "Ankit"),
    ("251943004018", "018", "Shashi kant Kumar"),
    ("251943004019", "019", "Jatin Gehlot"),
    ("251943004020", "020", "Triya Rai"),
    ("251943004021", "021", "Vedant Singh"),
    ("251943004022", "022", "Freya Tusharbhai Vaghela"),
    ("251943004023", "023", "Abhishek Mallavarapu"),
    ("251943004024", "024", "Sanghati Sarkar"),
    ("251943004025", "025", "Geethu Krishna"),
    ("251943004026", "026", "Harsh Yadav"),
    ("251943004027", "027", "Harsh Verma"),
    ("251943004028", "028", "Preetham Mukthi"),
    ("251943004029", "029", "Asmita A poal"),
    ("251943004030", "030", "Himani Chandel"),
    ("251943004032", "031", "Chandarlapati Rithvika Bhavana"),
    ("251943004033", "032", "Sanskriti Singh"),
    ("251943004034", "033", "Ankita Kumari"),
]


def _ensure_membership(db: Session, user_id: int, institution_id: int, role: str):
    membership = db.query(InstitutionMembership).filter(
        InstitutionMembership.user_id == user_id,
        InstitutionMembership.institution_id == institution_id,
    ).first()
    if not membership:
        membership = InstitutionMembership(
            user_id=user_id,
            institution_id=institution_id,
            role=role,
            status=MembershipStatus.ACTIVE.value,
            is_default=True,
        )
        db.add(membership)
        db.commit()
    return membership


def seed_database(db: Session):
    # Only allow demo/test seeding in pytest or when explicitly enabled
    if "PYTEST_CURRENT_TEST" not in os.environ and os.getenv("ENABLE_DEMO_SEED", "false").lower() != "true":
        return

    # 0. NSIT-IFSCS Institution & Settings
    nsit = db.query(Institution).filter(Institution.slug == "nsit-ifscs").first()
    if not nsit:
        nsit = Institution(
            name="NSIT - Institute of Forensic Sciences & Cyber Security",
            slug="nsit-ifscs",
            official_email="admin@nsit.ac.in",
            email_domain="nsit.ac.in",
            institution_type=InstitutionType.INSTITUTE.value,
            contact_person="System Administrator",
            status=InstitutionStatus.ACTIVE.value,
        )
        db.add(nsit)
        db.commit()
        db.refresh(nsit)

    nsit_settings = db.query(InstitutionSettings).filter(
        InstitutionSettings.institution_id == nsit.id
    ).first()
    if not nsit_settings:
        nsit_settings = InstitutionSettings(
            institution_id=nsit.id,
            academic_year="2026-27",
            timezone="Asia/Kolkata",
            primary_color="#2563eb",
            accent_color="#4f46e5",
            min_attendance_threshold=75,
            qr_rotation_seconds=15,
            default_session_duration_minutes=5,
            require_presence_code=True,
            allow_faculty_device_reset=True,
        )
        db.add(nsit_settings)
        db.commit()

    # 1. Institution Admin User
    admin_user = db.query(User).filter(User.email == "admin@nsit.ac.in").first()
    if not admin_user:
        admin_user = User(
            email="admin@nsit.ac.in",
            password_hash=hash_password("Admin@123"),
            full_name="System Administrator",
            role=UserRole.ADMIN.value,
            is_platform_admin=False,
            email_verified=True,
        )
        db.add(admin_user)
        db.commit()
        db.refresh(admin_user)
    _ensure_membership(db, admin_user.id, nsit.id, MembershipRole.INSTITUTION_ADMIN.value)

    # 2. Class
    cls = db.query(Class).filter(
        Class.institution_id == nsit.id,
        Class.code == "CSE-CS-3",
    ).first()
    if not cls:
        cls = Class(
            institution_id=nsit.id,
            name="B.Tech-M.Tech CSE (Cyber Security)",
            code="CSE-CS-3",
            department="Department of Cyber Security",
            semester="III",
            room_no="109",
            academic_year="2026-27",
            term_start=datetime.date(2026, 7, 22),
            term_end=datetime.date(2026, 12, 31),
        )
        db.add(cls)
        db.commit()
        db.refresh(cls)

    # 3. Faculty
    faculty_members = [
        ("akash.thakkar@nsit.ac.in", "Dr. Akash Thakkar", "FAC001", "Department of Cyber Security", "AT"),
        ("minal.shah@nsit.ac.in", "Dr. Minal Shah", "FAC002", "Department of Computer Science", "MS"),
        ("sailesh.iyer@nsit.ac.in", "Prof. (Dr.) Sailesh Iyer", "FAC003", "Department of Cyber Security", "SI"),
        ("nikunj.tahilramani@nsit.ac.in", "Dr. Nikunj Tahilramani", "FAC004", "Department of Cyber Security", "NT"),
        ("vishali.sharma@nsit.ac.in", "Dr. Vishali Sharma", "FAC005", "Department of Cyber Security", "VS"),
        ("hepi.suthar@nsit.ac.in", "Ms. Hepi Suthar", "FAC006", "Department of Cyber Security", "HS"),
    ]

    faculty_map = {}
    faculty_pwd_hash = hash_password("Faculty@123")
    for email, name, code, dept, abbrev in faculty_members:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                email=email,
                password_hash=faculty_pwd_hash,
                full_name=name,
                role=UserRole.FACULTY.value,
                email_verified=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)

        _ensure_membership(db, u.id, nsit.id, MembershipRole.FACULTY.value)

        f = db.query(Faculty).filter(
            Faculty.institution_id == nsit.id,
            Faculty.user_id == u.id,
        ).first()
        if not f:
            f = Faculty(
                institution_id=nsit.id,
                user_id=u.id,
                employee_code=code,
                department=dept,
                abbreviation=abbrev,
            )
            db.add(f)
            db.commit()
            db.refresh(f)

        faculty_map[abbrev] = f

    # 4. Subjects
    subjects_data = [
        ("CTBT-BSC-301", "Engineering Mathematics III", 4, SubjectType.THEORY.value),
        ("CTBT-PCC-301", "Data Structures & Algorithms", 3, SubjectType.THEORY.value),
        ("CTBT-PCC-302", "Database Management Systems", 3, SubjectType.THEORY.value),
        ("CTBT-PCC-303", "Computer Programming with Python", 2, SubjectType.THEORY.value),
        ("CTBT-PCC-304", "Computer Organization & Microprocessors", 3, SubjectType.THEORY.value),
        ("CTBT-ESC-301", "Essentials of Cyber Security", 3, SubjectType.THEORY.value),
        ("CTBT-PCC-301L", "Data Structure & Algorithms Laboratory", 2, SubjectType.LABORATORY.value),
        ("CTBT-PCC-302L", "Database Management Systems Laboratory", 2, SubjectType.LABORATORY.value),
        ("CTBT-PCC-303L", "Computer Programming with Python Laboratory", 4, SubjectType.LABORATORY.value),
        ("CTBT-PCC-304L", "Computer Organization & Microprocessors Laboratory", 2, SubjectType.LABORATORY.value),
    ]

    subject_map = {}
    for code, name, credits, stype in subjects_data:
        sub = db.query(Subject).filter(
            Subject.institution_id == nsit.id,
            Subject.code == code,
        ).first()
        if not sub:
            sub = Subject(
                institution_id=nsit.id,
                code=code,
                name=name,
                credits=credits,
                subject_type=stype,
            )
            db.add(sub)
            db.commit()
            db.refresh(sub)
        subject_map[code] = sub

    # 5. Students (33 students)
    student_pwd_hash = hash_password("Student@123")
    for enroll, roll, name in STUDENT_SEED_DATA:
        email = f"student{roll}@nsit.ac.in"
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                email=email,
                password_hash=student_pwd_hash,
                full_name=name,
                role=UserRole.STUDENT.value,
                email_verified=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)

        _ensure_membership(db, u.id, nsit.id, MembershipRole.STUDENT.value)

        st = db.query(Student).filter(
            Student.institution_id == nsit.id,
            Student.user_id == u.id,
        ).first()
        if not st:
            st = Student(
                institution_id=nsit.id,
                user_id=u.id,
                enrollment_no=enroll,
                roll_no=roll,
                class_id=cls.id,
                semester="III",
                branch="Cyber Security",
            )
            db.add(st)
            db.commit()
            db.refresh(st)

    # 6. Timetable Entries
    timetable_schedule = [
        (0, "09:30", "10:25", "CTBT-PCC-301", "MS", "109"),
        (0, "10:25", "11:20", "CTBT-BSC-301", "AT", "109"),
        (0, "11:20", "12:15", "CTBT-PCC-302", "SI", "109"),
        (0, "13:15", "14:10", "CTBT-PCC-303", "NT", "109"),
        (0, "14:10", "15:05", "CTBT-ESC-301", "HS", "109"),
        (0, "15:05", "16:00", "CTBT-PCC-304", "VS", "109"),
        (1, "09:30", "10:25", "CTBT-PCC-304", "VS", "109"),
        (1, "10:25", "12:15", "CTBT-PCC-303L", "NT", "108 C"),
        (1, "13:15", "15:05", "CTBT-PCC-302L", "MS", "108 C"),
        (1, "15:05", "16:00", "CTBT-ESC-301", "HS", "109"),
        (2, "09:30", "10:25", "CTBT-PCC-301", "MS", "109"),
        (2, "10:25", "11:20", "CTBT-BSC-301", "AT", "109"),
        (2, "11:20", "12:15", "CTBT-PCC-302", "SI", "109"),
        (2, "14:10", "16:00", "CTBT-PCC-304L", "VS", "108 C"),
        (3, "09:30", "10:25", "CTBT-PCC-304", "VS", "109"),
        (3, "10:25", "12:15", "CTBT-PCC-303L", "NT", "108 C"),
        (3, "13:15", "14:10", "CTBT-BSC-301", "AT", "109"),
        (3, "14:10", "16:00", "CTBT-PCC-301L", "MS", "108 C"),
        (4, "09:30", "10:25", "CTBT-ESC-301", "HS", "109"),
        (4, "10:25", "11:20", "CTBT-BSC-301", "AT", "109"),
        (4, "11:20", "12:15", "CTBT-PCC-302", "SI", "109"),
        (4, "14:10", "15:05", "CTBT-PCC-303", "NT", "109"),
        (4, "15:05", "16:00", "CTBT-PCC-301", "MS", "109"),
    ]

    for day, s_time, e_time, sub_code, fac_abbrev, room in timetable_schedule:
        st = datetime.datetime.strptime(s_time, "%H:%M").time()
        et = datetime.datetime.strptime(e_time, "%H:%M").time()
        sub = subject_map[sub_code]
        fac = faculty_map[fac_abbrev]

        te = db.query(TimetableEntry).filter(
            TimetableEntry.institution_id == nsit.id,
            TimetableEntry.class_id == cls.id,
            TimetableEntry.subject_id == sub.id,
            TimetableEntry.day_of_week == day,
            TimetableEntry.start_time == st,
        ).first()

        if not te:
            te = TimetableEntry(
                institution_id=nsit.id,
                class_id=cls.id,
                subject_id=sub.id,
                faculty_id=fac.id,
                day_of_week=day,
                start_time=st,
                end_time=et,
                room=room,
                effective_from=datetime.date(2026, 7, 22),
                effective_until=datetime.date(2026, 12, 31),
            )
            db.add(te)
            db.commit()
            db.refresh(te)

    db.commit()
    print("Database seeding (NSIT-IFSCS multi-tenant structure) completed successfully!")


def bootstrap_platform_admin(db: Session) -> bool:
    """
    Creates or promotes an initial Platform Admin (and optional NSIT Institution Admin
    membership) strictly from explicit BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD
    environment variables. Never embeds default credentials in code or logs.
    """
    raw_email = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    raw_password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")
    if not raw_email or len(raw_password) < 8:
        return False

    set_tenant_context(db, None, is_platform_admin=True, local=False)
    try:
        user = db.query(User).filter(User.email == raw_email).first()
        if not user:
            user = User(
                email=raw_email,
                password_hash=hash_password(raw_password),
                full_name=os.getenv("BOOTSTRAP_ADMIN_NAME", "SmartAttend Dev Admin").strip() or "SmartAttend Dev Admin",
                role="PLATFORM_ADMIN",
                is_platform_admin=True,
                email_verified=True,
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        else:
            user.password_hash = hash_password(raw_password)
            user.is_platform_admin = True
            user.is_active = True
            user.email_verified = True
            db.commit()

        if os.getenv("BOOTSTRAP_PURGE_TEST_DATA", "false").strip().lower() == "true":
            nsit = db.query(Institution).filter(Institution.slug == "nsit-ifscs").first()
            nsit_id = nsit.id if nsit else None
            for model in (
                AttendanceRecord,
                SessionPresenceWindow,
                AttendanceSession,
                ScheduledLecture,
                TimetableEntry,
                DeviceResetLog,
                Device,
                Student,
                Faculty,
                Subject,
                Class,
                BulkImportJob,
                InstitutionInvite,
                UsageMetrics,
                UserSession,
                AuditLog,
                InstitutionMembership,
            ):
                db.query(model).delete(synchronize_session=False)

            if nsit_id is not None:
                db.query(InstitutionSettings).filter(InstitutionSettings.institution_id != nsit_id).delete(synchronize_session=False)
                db.query(Institution).filter(Institution.id != nsit_id).delete(synchronize_session=False)
            else:
                db.query(InstitutionSettings).delete(synchronize_session=False)
                db.query(Institution).delete(synchronize_session=False)

            db.query(User).filter(User.id != user.id).delete(synchronize_session=False)
            db.commit()
            print(">> Purged past staging data, retaining root institution and bootstrapped admin.", flush=True)

        if os.getenv("BOOTSTRAP_ADMIN_JOIN_NSIT", "false").strip().lower() == "true":
            nsit = db.query(Institution).filter(Institution.slug == "nsit-ifscs").first()
            if nsit:
                _ensure_membership(db, user.id, nsit.id, MembershipRole.INSTITUTION_ADMIN.value)

        print(">> Bootstrapped platform administrator account from environment.", flush=True)
        return True
    finally:
        clear_tenant_context(db)
