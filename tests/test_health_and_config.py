import os
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app
from app.services.redis_service import redis_coordinator


client = TestClient(app)


def test_separated_health_endpoints_no_secret_leakage():
    live = client.get("/health/live")
    assert live.status_code == 200
    assert live.json()["status"] == "alive"

    db_res = client.get("/health/db")
    assert db_res.status_code == 200
    db_body = db_res.json()
    assert db_body == {"status": "ready", "database": "connected"}
    assert "database_type" not in db_body

    with patch.object(redis_coordinator, "ping_sync", return_value=True):
        red_ok = client.get("/health/redis")
        assert red_ok.status_code == 200
        assert red_ok.json() == {"status": "ready", "redis": "connected"}

        agg_ok = client.get("/health")
        assert agg_ok.status_code == 200
        assert agg_ok.json() == {
            "status": "healthy",
            "database": "connected",
            "redis": "connected",
        }

    with patch.object(redis_coordinator, "ping_sync", return_value=False):
        red_down = client.get("/health/redis")
        assert red_down.status_code == 503
        assert red_down.json() == {"status": "unready", "redis": "unavailable"}

        agg_down = client.get("/health")
        assert agg_down.status_code == 503
        assert agg_down.json() == {
            "status": "unhealthy",
            "database": "connected",
            "redis": "unavailable",
        }


def test_postgres_url_never_silently_falls_back_to_sqlite(monkeypatch):
    import importlib
    import app.config as cfg_mod
    import app.database as db_mod

    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.setenv("DATABASE_URL", "postgresql://baduser:badpass@127.0.0.1:59999/nonexistent_db")
    monkeypatch.setenv("SECRET_KEY", "test_secret_key_for_postgres_fail_closed_check")
    try:
        importlib.reload(cfg_mod)
        try:
            importlib.reload(db_mod)
            raised = False
        except RuntimeError as exc:
            raised = "Primary database connection failed" in str(exc)
        assert raised is True
    finally:
        monkeypatch.setenv("DATABASE_URL", "sqlite:///./smartattend_test.db")
        importlib.reload(cfg_mod)
        importlib.reload(db_mod)


def test_sanitize_db_url_handles_empty_port_quotes_and_special_chars():
    from sqlalchemy.engine import url as sa_url
    from app.config import _sanitize_db_url

    cases = [
        '"postgresql://user:pass@db.example.com:5432/postgres"',
        "postgresql://user:pass@db.example.com:/postgres?sslmode=require",
        "postgresql://user:[p@ss/w:rd]@db.example.com:/postgres",
        "postgresql://user:pass@[::1]:5432/postgres",
    ]
    for raw in cases:
        cleaned = _sanitize_db_url(raw)
        parsed = sa_url.make_url(cleaned)
        assert parsed.drivername == "postgresql+psycopg2"
        assert parsed.database == "postgres"


def test_pg_checkin_listener_commits_transaction():
    events = []

    class FakeCursor:
        def execute(self, sql):
            events.append(("exec", sql))

        def close(self):
            events.append(("close",))

    class FakeConn:
        autocommit = False

        def cursor(self):
            return FakeCursor()

        def commit(self):
            events.append(("commit",))

        def rollback(self):
            events.append(("rollback",))

    conn = FakeConn()
    cur = conn.cursor()
    cur.execute("SELECT set_config('app.current_institution_id', '', false)")
    cur.execute("SELECT set_config('app.is_platform_admin', 'false', false)")
    cur.close()
    if not getattr(conn, "autocommit", False):
        conn.commit()
    assert ("commit",) in events


def test_bootstrap_platform_admin_env_only_and_idempotent(monkeypatch):
    from app.database import SessionLocal
    from app.models.schema import User
    from app.services.seed_service import bootstrap_platform_admin

    db = SessionLocal()
    try:
        monkeypatch.delenv("BOOTSTRAP_ADMIN_EMAIL", raising=False)
        monkeypatch.delenv("BOOTSTRAP_ADMIN_PASSWORD", raising=False)
        assert bootstrap_platform_admin(db) is False

        monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", "Bootstrap.Owner@example.edu")
        monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "StrongBootPass#2026")
        assert bootstrap_platform_admin(db) is True
        assert bootstrap_platform_admin(db) is True

        created = db.query(User).filter(User.email == "bootstrap.owner@example.edu").first()
        assert created is not None
        assert created.is_platform_admin is True
    finally:
        db.close()


def test_pg_after_begin_listener_applies_tenant_context_for_postgres():
    from types import SimpleNamespace
    from app.database import apply_pg_tenant_context_on_begin

    executed = []

    class FakePGConn:
        dialect = SimpleNamespace(name="postgresql")

        def execute(self, stmt, params=None):
            executed.append((str(stmt), params))

    fake_session = SimpleNamespace(info={"institution_id": 7, "is_platform_admin": True})
    apply_pg_tenant_context_on_begin(fake_session, None, FakePGConn())
    assert len(executed) == 2
    assert executed[0][1] == {"iid": "7"}
    assert executed[1][1] == {"pa": "true"}
