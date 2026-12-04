# SmartAttend — Database Backup & Recovery Guide

## 1. Preserved Legacy Snapshot

Before applying multi-tenant SaaS schema migrations (`002_multi_tenant_saas`), a verified online SQLite backup was created from commit `962abcb`:

- **Backup path (gitignored):** `backups/smartattend_legacy_backup_962abcb.db`
- **File size:** `344,064` bytes
- **Integrity check:** `PRAGMA integrity_check -> ok`
- **Legacy row counts verified:** `41` users, `2` classes, `10` subjects, `34` students, `6` faculty, `23` timetable_entries
- **Schema revision at snapshot:** `001_trusted_device`

> **Git / Secret Hygiene:** `backups/` is listed in `.gitignore`. Never commit live database dumps, PII, or credentials into version control.

---

## 2. Restoring the Legacy SQLite Snapshot

1. Stop any running backend server connected to `smartattend.db`.
2. Switch to the preserved legacy branch or copy into an isolated legacy folder:
   ```powershell
   git checkout legacy/stable
   Copy-Item backups/smartattend_legacy_backup_962abcb.db smartattend.db -Force
   ```
3. Verify SQLite integrity before starting the legacy backend:
   ```powershell
   .\venv\Scripts\python.exe -c "import sqlite3; c=sqlite3.connect('smartattend.db'); print(c.execute('PRAGMA integrity_check').fetchone())"
   ```

---

## 3. Production PostgreSQL Backup & Restore

In commercial multi-institution production deployments (shared PostgreSQL with Row-Level Security policies), always perform backups before running Alembic upgrades:

### Pre-Migration Logical Backup

```bash
pg_dump --format=custom --no-owner --no-acl \
  --file="smartattend_pg_$(date +%Y%m%d_%H%M%S).dump" \
  "$DATABASE_URL"
```

### Verification (Dry-Run Restore to Temporary DB)

```bash
createdb smartattend_verify_restore
pg_restore --clean --if-exists --no-owner --no-acl \
  --dbname="smartattend_verify_restore" \
  smartattend_pg_YYYYMMDD_HHMMSS.dump
psql -d smartattend_verify_restore -c "SELECT version_num FROM alembic_version;"
dropdb smartattend_verify_restore
```

### Emergency Rollback Restore

```bash
pg_restore --clean --if-exists --no-owner --no-acl \
  --dbname="$DATABASE_URL" \
  smartattend_pg_YYYYMMDD_HHMMSS.dump
```

If rolling back only the schema without replacing newer rows (non-destructive downgrade):

```bash
cd backend
alembic downgrade 001_trusted_device
```

---

## 4. Credential Rotation Policy

Before promoting any environment to production:

1. Generate a fresh 64-byte cryptographic `SECRET_KEY`:
   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(64))"
   ```
2. Rotate PostgreSQL credentials in the managed database provider and update `DATABASE_URL`.
3. Rotate Redis AUTH passwords (`REDIS_URL`).
4. Note that changing `SECRET_KEY` invalidates active JWT access tokens and rotating QR windows immediately (`select_institution` / login refresh re-authenticates seamlessly).
