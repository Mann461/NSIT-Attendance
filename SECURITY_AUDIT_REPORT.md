# SmartAttend SaaS — Security Audit & Remediation Report

## 1. Executive Summary

SmartAttend has been transformed from a single-institution prototype into a multi-tenant commercial SaaS platform with hardened authentication, fail-closed production configuration, strict tenant isolation (including PostgreSQL Row-Level Security policies), invitation-only onboarding, cryptographic 15-second synchronized QR/presence verification, and retained trusted-device anti-proxy enforcement.

---

## 2. Remediated Vulnerabilities & Security Controls

### 2.1 Fail-Closed Secret & Production Database Enforcement
- **Previous Risk:** Legacy codebase contained fallback JWT secret behavior and hardcoded default configuration.
- **Remediation:** `backend/app/config.py` and `backend/app/database.py` enforce `SECRET_KEY` (failing fast if missing or equal to unsafe placeholders in production) and block SQLite in `ENVIRONMENT=production`, requiring PostgreSQL. `docker-compose.yml` requires explicit `POSTGRES_PASSWORD` and `SECRET_KEY` environment substitution.

### 2.2 Global Identity, HttpOnly Cookies & Token Hygiene
- **Previous Risk:** Auth tokens passed in HTTP query strings (`?token=`) and local demo quick-login shortcuts in frontend login UI.
- **Remediation:**
  - `backend/app/auth/deps.py` (`extract_bearer_or_cookie_token`) explicitly rejects HTTP query-parameter JWTs (`401`).
  - `POST /api/v1/auth/login` sets `HttpOnly`, `SameSite=Lax` cookies (`smartattend_session`, `smartattend_refresh`) with `COOKIE_SECURE` configurable for HTTPS.
  - Refresh tokens rotate per session and revoke via `UserSession.revoked_at` / `jti` on `/api/v1/auth/logout`.
  - All demo quick-login shortcuts were removed from `frontend/src/app/login/page.tsx`.
  - Root `main.py` now delegates directly to canonical `backend/app/main.py` (`uvicorn main:app` no longer serves stale `app/` code).

### 2.3 Multi-Institution Isolation & Privilege Escalation Guards
- **Isolation Controls:** Every academic, attendance, device, onboarding, and audit table carries `institution_id` with tenant-scoped unique constraints and indexes (`backend/alembic/versions/002_multi_tenant_saas.py`).
- **PostgreSQL RLS:** `002_multi_tenant_saas.py` enables and forces PostgreSQL Row-Level Security (`tenant_isolation_*` policies) using `app.current_institution_id` and `app.is_platform_admin`, initialized per request via `set_tenant_context` and cleaned up on connection checkin (`pool` event listener in `backend/app/database.py`).
- **Header & Switcher Protection:** Mismatched `X-Institution-Id` headers against the active JWT `institution_id` claim are rejected (`403`) in `backend/app/auth/deps.py`.
- **Privilege Escalation Prevention:** Invitations (`create_institution_invite`), manual account creation, role updates (`PATCH /api/v1/onboarding/members/{id}/role`), and bulk CSV/Excel imports strictly forbid assigning `PLATFORM_ADMIN`. Last active `INSTITUTION_ADMIN` cannot be demoted or suspended.

### 2.4 15-Second Synchronized QR & Classroom Presence Challenge
- **Server-Side Window Sync:** Both QR token HMAC signature and classroom presence code share `window_index = floor(unix_server_time / 15)` (`backend/app/auth/security.py`).
- **Unpredictability:** Presence codes are cryptographically random per `(session_id, window_index)` stored in `SessionPresenceWindow` (unique constraint `uq_presence_session_window`) and cached optionally in Redis (`presence:{session_id}:{window_index}`). Knowledge of `rotating_token` cannot derive `presence_code`.
- **Anti-Leakage:** Student-facing endpoints (`/details` when called by students, `/timetable/schedule`) redact live `rotating_token` and `presence_code`. Only authenticated faculty/institution admins can call `GET /api/v1/attendance/session/{id}/rotating-token` (`require_faculty`).
- **Static Token Rejection:** Legacy static `sec_tok_...` QR tokens are explicitly rejected by `mark_student_attendance` (`400`).

### 2.5 Trusted-Device Anti-Proxy Retention & Hardening
- **Frontend Fake Fallback Removed:** Removed the legacy `404` fallback in `frontend/src/app/attendance/[token]/page.tsx` that previously generated unsigned `dev_...` tokens locally in `localStorage`.
- **Cryptographic Device Secret:** `Device` records store SHA-256 hashes (`device_secret_hash`) of cryptographic secrets validated on `/api/v1/attendance/mark`. Only one `ACTIVE` device per `(institution_id, student_id)` is allowed (enforced at DB constraint level).
- **Concurrency Fix:** Concurrent double-tap check-in requests from the same enrolled device return `ALREADY_RECORDED` (`200`) rather than misclassifying the student's own second request as another user's proxy attempt, while genuinely different student attempts on an already-used device remain blocked (`400`, audited as `PROXY_ATTENDANCE_ATTEMPT`).

### 2.6 Commercial Scope Verification
- Zero payment gateway SDKs (Stripe, Razorpay, etc.), subscription tiers, or billing models exist in `backend/`, `frontend/src/`, `.env.example`, or Docker configs.

---

## 3. Known Environmental Limitations Observed During Verification
- PostgreSQL server (`psql` / `pg_dump`) and Redis daemon (`redis-server`) are not installed on the local Windows build host. Therefore:
  - Migration SQL/RLS policies in `002_multi_tenant_saas.py` were inspected and tested across SQLite upgrade/downgrade/upgrade roundtrips (`tests/test_multi_tenant_models.py`, `50` automated backend tests).
  - Redis multi-worker pub/sub was tested with fallback & mocked Redis client behavior; live multi-replica PostgreSQL RLS execution should be verified in staging CI against PostgreSQL 15+ and Redis 7+.
