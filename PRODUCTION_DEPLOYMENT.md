# SmartAttend — Commercial SaaS Production Deployment Guide

## 1. Architecture Overview

SmartAttend SaaS runs as a stateless FastAPI backend + Next.js 14 frontend backed by shared PostgreSQL (with tenant isolation and PostgreSQL Row-Level Security) and Redis (rate limiting, 15s presence code coordination, and WebSocket pub/sub).

- **Backend Entrypoint:** `backend/app/main.py` (`main:app` in root forwards cleanly to `backend/app/main.py`)
- **Frontend Entrypoint:** `frontend/` (Next.js 14 TypeScript application)
- **Database Schema Revision:** `002_multi_tenant_saas` (upgraded from `001_trusted_device`)
- **Legacy Preservation:** Untouched original single-institution build preserved on branch `legacy/stable` (see `LEGACY_SETUP.md`).

---

## 2. Required Production Environment Variables

In `ENVIRONMENT=production`, `backend/app/config.py` and `backend/app/database.py` **fail closed** if required security or PostgreSQL settings are missing:

| Variable | Required in Prod | Description |
|---|---|---|
| `ENVIRONMENT` | Yes | Must be `production` |
| `DATABASE_URL` | Yes | PostgreSQL connection URL (`postgresql://...`; SQLite blocked in production) |
| `SECRET_KEY` | Yes | Strong cryptographic signing secret (>=32 random bytes; no fallback default) |
| `REDIS_URL` | Recommended | `redis://...` for distributed rate limiting, 15s code lookup & WS pub/sub |
| `COOKIE_SECURE` | Yes | `true` for HTTPS deployments (`HttpOnly`, `SameSite=Lax`) |
| `CORS_ORIGINS` | Yes | Comma-separated allowed frontend origins |
| `QR_ROTATION_SECONDS` | Fixed | `15` (synchronized server-side QR and classroom presence code window) |
| `QR_CLOCK_SKEW_WINDOWS` | Optional | `1` |
| `QR_BOUNDARY_GRACE_SECONDS` | Optional | `3` |
| `NEXT_PUBLIC_API_URL` | Yes (Frontend) | Public HTTPS origin of the FastAPI backend |
| `NEXT_PUBLIC_APP_URL` | Yes (Frontend) | Public HTTPS origin of the Next.js frontend (embedded into QR URLs) |

---

## 3. Docker Compose Deployment

Configure environment variables (e.g., via `.env`, never committed to git):

```bash
POSTGRES_USER=smartattend
POSTGRES_PASSWORD=<strong-db-password>
POSTGRES_DB=smartattend_db
SECRET_KEY=<cryptographic-secret>
CORS_ORIGINS=https://attendance.yourcampus.edu
NEXT_PUBLIC_API_URL=https://api.attendance.yourcampus.edu
NEXT_PUBLIC_APP_URL=https://attendance.yourcampus.edu
COOKIE_SECURE=true
```

Start PostgreSQL, Redis, migrations, FastAPI, and Next.js:

```bash
docker compose up -d --build
```

Verify health checks:

```bash
curl -f http://localhost:8000/health
```

---

## 4. Render / Managed Cloud Deployment

`render.yaml` is preconfigured for the backend web service:

- **Build command:** `pip install -r backend/requirements.txt`
- **Start command:** `cd backend && alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Add managed PostgreSQL (`DATABASE_URL`) and managed Redis (`REDIS_URL`) in Render environment settings.
- Deploy `frontend/` on Vercel / Netlify / Node container with `npm ci && npm run build` and `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_APP_URL` set.

---

## 5. Multi-Institution Onboarding Flow

1. **First Institution (`nsit-ifscs`):** Automatically created & linked during `002_multi_tenant_saas` Alembic upgrade with all historical records preserved under `institution_id`.
2. **New Institutions:** Submit workspace requests via `/register-institution` (`POST /api/v1/institutions/register`). Status starts as `PENDING`.
3. **Platform Admin Approval:** Platform Admin logs into `/platform`, reviews pending requests, and activates institutions (`POST /api/v1/platform/institutions/{id}/status`).
4. **Institution Onboarding:** Institution Admins invite students/faculty manually (`/admin` -> Members & Invites) or upload CSV/Excel rosters (`/admin` -> Bulk CSV / Excel Import).
5. **Global Identity & Switching:** Users belonging to multiple institutions authenticate once at `/login`, pick their active institution (`POST /api/v1/auth/select-institution`), and can switch workspaces from the top navbar.

> **Commercial Licensing Model:** No subscription tiers, billing modules, or payment gateways exist in this platform.
