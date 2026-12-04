# SmartAttend Legacy Version (`legacy/stable`) — Independent Execution & Backup Guide

## 1. Preserved Legacy Reference
- **Branch**: `legacy/stable` (created from `main` at commit `962abcb`)
- **Purpose**: Untouched, independently runnable single-institution NSIT-IFSCS prototype.
- **Canonical Backend**: `backend/app` (entry point `backend/run.py` or `uvicorn app.main:app` inside `backend/`)
- **Frontend**: `frontend/` (Next.js 14)

> Never merge `development/saas` changes into `legacy/stable`. Keep separate working directories or Git worktrees if running both concurrently.

---

## 2. Running the Legacy Version Independently

### Option A: Separate Git Worktree (Recommended)
```bash
git worktree add ../smartattend-legacy legacy/stable
cd ../smartattend-legacy
```

### Environment Configuration
Create `.env` in the legacy directory based on `.env.example`:
```env
DATABASE_URL=sqlite:///./smartattend.db
SECRET_KEY=<generate-a-long-random-secret>
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
PORT=8000
```

### Database Setup (Legacy)
```bash
# Run existing Alembic migration (revision 001_trusted_device)
python -m alembic -c backend/alembic.ini upgrade head
```

### Backend Startup (Legacy)
```bash
python -m venv venv
# Windows: venv\Scripts\activate  |  Linux/macOS: source venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python run.py
# API listens on http://localhost:8000
```

### Frontend Startup (Legacy)
```bash
cd frontend
npm install
# Optional: set NEXT_PUBLIC_API_URL=http://localhost:8000
npm run dev
# UI listens on http://localhost:3000
```

### Docker Startup (Legacy)
Note: Verify `frontend/Dockerfile` exists before running `docker compose up --build` if using the legacy `docker-compose.yml`, and override `POSTGRES_PASSWORD` / `SECRET_KEY` via environment variables rather than leaving defaults.
```bash
docker compose up --build
```

---

## 3. Database Backup & Restoration

### Local SQLite Backup (Verified Before SaaS Migration)
- **Backup File**: `backups/smartattend_legacy_backup_962abcb.db` (ignored by Git via `.gitignore`)
- **Integrity Check**: `PRAGMA integrity_check` returned `ok`
- **Row Snapshot**: `users=41`, `classes=2`, `subjects=10`, `students=34`, `faculty=6`, `timetable_entries=23`, `alembic_version=1` (`001_trusted_device`)

Restore SQLite backup:
```powershell
Copy-Item backups\smartattend_legacy_backup_962abcb.db smartattend.db -Force
```

### Remote PostgreSQL Backup (Run Against Active Production DB Before Schema Changes)
`pg_dump` is not installed in the local Windows environment used for development; execute the following from a host with PostgreSQL client tools and valid rotated credentials:
```bash
pg_dump --format=custom --no-owner --no-acl "$LEGACY_DATABASE_URL" -f backups/pg_legacy_pre_saas.dump
pg_restore --list backups/pg_legacy_pre_saas.dump
```
Restore if needed:
```bash
pg_restore --clean --if-exists --no-owner --no-acl -d "$TARGET_DATABASE_URL" backups/pg_legacy_pre_saas.dump
```

---

## 4. Credential Rotation Notice
Before deploying either legacy or SaaS to production:
1. Rotate the exposed PostgreSQL/Supabase password previously embedded in source config.
2. Generate a fresh `SECRET_KEY` (`python -c "import secrets; print(secrets.token_urlsafe(64))"`).
3. Coordinate with the repository owner before running any Git history rewrite (`git filter-repo`) on shared remotes.
