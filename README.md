# SmartAttend — Commercial Multi-Institution Attendance SaaS Platform

**SmartAttend** is a multi-tenant commercial academic attendance platform built for colleges, autonomous institutes, and universities. Each institution operates inside an isolated workspace (`institution_id` + PostgreSQL Row-Level Security policies), while global user accounts can hold distinct institutional roles across multiple campuses.

**Narnarayan Shastri Institute of Technology - IFSCS (`nsit-ifscs`)** is preserved as the first active tenant on the platform alongside its standalone legacy codebase on branch `legacy/stable`.

---

## Key Platform Capabilities

- **Multi-Institution Tenant Isolation:** Shared PostgreSQL schema with strict `institution_id` ownership, tenant-scoped unique constraints/indexes, and enforced PostgreSQL RLS (`002_multi_tenant_saas`).
- **Global Identity & Multi-Campus Roles:** One verified user account can serve as `INSTITUTION_ADMIN`, `FACULTY`, or `STUDENT` across multiple institutions via `InstitutionMembership` (plus platform governance via `is_platform_admin`).
- **Invitation-Only Onboarding:** No unauthenticated student/faculty self-signup. Institutions onboard cohorts via manual creation (`/api/v1/onboarding/accounts/manual`), signed expiring invite links (`/invite`), or idempotent **CSV / Excel (`.xlsx`) bulk import** (`/admin` -> Bulk CSV / Excel Import).
- **Synchronized 15-Second Anti-Proxy Protocol:**
  - Server-synchronized **15-second HMAC-SHA256 rotating QR tokens** (`window_index = floor(unix_server_time / 15)`).
  - Independent, cryptographically random **4-digit classroom presence code** locked to the exact same 15-second window (`SessionPresenceWindow`).
  - **1:1 Trusted-Device Binding** per `(institution_id, student_id)` with SHA-256 cryptographic device secrets (`device_secret_hash`) and faculty/admin-authorized replacement audit logs (`device_reset_logs`).
- **Zero Subscriptions or Payment Gateways:** Pure institutional deployment without billing plans, checkout walls, or subscription restrictions.

---

## Repository & Branch Organization

- `main`: Preserved original single-institution release (`962abcb`) until SaaS approval.
- `legacy/stable`: Untouched runnable single-institution archive (`962abcb`).
- `development/saas`: Active multi-tenant commercial SaaS development branch.
- `release/saas-v1`: Production-ready multi-institution SaaS release branch.

---

## Local Development Quickstart

### 1. Backend (`backend/app`)

```powershell
python -m venv venv
.\venv\Scripts\activate
pip install -r backend/requirements.txt

cd backend
alembic upgrade head
cd ..

$env:SECRET_KEY="replace-with-local-dev-secret-key-min-32-chars"
$env:PYTHONPATH="backend"
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (`frontend/`)

```powershell
cd frontend
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Documentation Index

- **[LEGACY_SETUP.md](LEGACY_SETUP.md)** — Running the untouched original single-institution build (`legacy/stable`) independently.
- **[PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md)** — Docker Compose (`Postgres + Redis + Backend + Frontend`), Render, environment variables, and multi-tenant onboarding workflows.
- **[DATABASE_BACKUP_RECOVERY.md](DATABASE_BACKUP_RECOVERY.md)** — SQLite snapshot verification (`backups/smartattend_legacy_backup_962abcb.db`), PostgreSQL `pg_dump`/`pg_restore`, Alembic rollback, and secret rotation.
- **[SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md)** — Multi-tenant isolation controls, PostgreSQL RLS, 15-second QR/presence cryptography, trusted-device hardening, and verified test coverage.
- **[PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)** — Measured multi-scale benchmarks across 500, 1,500, and 3,000 students / 20,000 records.
