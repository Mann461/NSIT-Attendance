from datetime import datetime, timezone, timedelta, date
from typing import Optional
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.config import settings

# Indian Standard Time (IST, UTC+5:30) default timezone
IST_TIMEZONE = timezone(timedelta(hours=5, minutes=30))


def current_ist_date() -> date:
    """Returns current date in Indian Standard Time (IST, UTC+5:30)."""
    return datetime.now(timezone.utc).astimezone(IST_TIMEZONE).date()


def utc_now() -> datetime:
    """Returns timezone-safe UTC datetime compatible with SQLite and Postgres."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


connect_args = {}
engine_kwargs = {"echo": False, "pool_pre_ping": True}

if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False, "timeout": 30}
else:
    if "postgres" in settings.DATABASE_URL and "sslmode" not in settings.DATABASE_URL:
        connect_args = {"sslmode": "prefer"}
    engine_kwargs.update({"pool_size": 20, "max_overflow": 30, "pool_recycle": 1800})

try:
    engine = create_engine(
        settings.DATABASE_URL,
        connect_args=connect_args,
        **engine_kwargs,
    )
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    print(f">> Successfully connected to database: {settings.DATABASE_URL.split('://')[0]}", flush=True)
except Exception as e:
    # Never silently fall back to SQLite when PostgreSQL or strict DB mode is configured
    import os
    env_mode = os.getenv("ENVIRONMENT", "development").lower()
    is_postgres_url = settings.DATABASE_URL.startswith("postgresql")
    if (
        env_mode == "production"
        or is_postgres_url
        or os.getenv("STRICT_DB_CHECK", "false").lower() == "true"
    ):
        raise RuntimeError(f"Primary database connection failed in {env_mode} mode: {e}") from e
    raise RuntimeError(f"SQLite database initialization failed: {e}") from e

if settings.DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
else:
    # Ensure pooled PostgreSQL connections never carry stale tenant session variables
    @event.listens_for(engine, "checkin")
    def reset_pg_tenant_context_on_checkin(dbapi_connection, connection_record):
        try:
            cursor = dbapi_connection.cursor()
            cursor.execute("SELECT set_config('app.current_institution_id', '', false)")
            cursor.execute("SELECT set_config('app.is_platform_admin', 'false', false)")
            cursor.close()
            if not getattr(dbapi_connection, "autocommit", False):
                dbapi_connection.commit()
        except Exception:
            try:
                dbapi_connection.rollback()
            except Exception:
                pass


def set_tenant_context(
    db: Session,
    institution_id: Optional[int],
    is_platform_admin: bool = False,
    local: bool = True,
) -> None:
    """
    Establishes PostgreSQL transaction-local tenant context for Row-Level Security (RLS)
    and stores active context on db.info for application-level verification.
    """
    db.info["institution_id"] = institution_id
    db.info["is_platform_admin"] = bool(is_platform_admin)

    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        inst_val = str(int(institution_id)) if institution_id is not None else ""
        pa_val = "true" if is_platform_admin else "false"
        db.execute(
            text("SELECT set_config('app.current_institution_id', :iid, :is_local)"),
            {"iid": inst_val, "is_local": local},
        )
        db.execute(
            text("SELECT set_config('app.is_platform_admin', :pa, :is_local)"),
            {"pa": pa_val, "is_local": local},
        )


def clear_tenant_context(db: Session) -> None:
    """Clears tenant context on the session before returning connection to pool."""
    db.info.pop("institution_id", None)
    db.info.pop("is_platform_admin", None)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        try:
            db.execute(text("SELECT set_config('app.current_institution_id', '', false)"))
            db.execute(text("SELECT set_config('app.is_platform_admin', 'false', false)"))
            db.commit()
        except Exception:
            try:
                db.rollback()
            except Exception:
                pass


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@event.listens_for(Session, "after_begin")
def apply_pg_tenant_context_on_begin(session, transaction, connection):
    """
    Re-apply transaction-local PostgreSQL RLS GUCs on every transaction start.
    This preserves tenant/platform context even when an endpoint performs
    multiple commits in one request (where commit returns the pooled connection
    and checkin resets session-level GUCs).
    """
    if connection.dialect.name != "postgresql":
        return
    inst_id = session.info.get("institution_id")
    is_pa = bool(session.info.get("is_platform_admin", False))
    if inst_id is not None or is_pa:
        inst_val = str(int(inst_id)) if inst_id is not None else ""
        pa_val = "true" if is_pa else "false"
        connection.execute(
            text("SELECT set_config('app.current_institution_id', :iid, true)"),
            {"iid": inst_val},
        )
        connection.execute(
            text("SELECT set_config('app.is_platform_admin', :pa, true)"),
            {"pa": pa_val},
        )


Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        # Always start with a clean, fail-closed tenant context
        db.info["institution_id"] = None
        db.info["is_platform_admin"] = False
        yield db
    finally:
        clear_tenant_context(db)
        db.close()
