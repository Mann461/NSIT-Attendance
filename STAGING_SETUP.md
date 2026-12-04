# SmartAttend — Local Docker Staging Setup Guide (Windows PowerShell)

## 1. Prerequisites & Missing Local Infrastructure

On this workstation, the Phase 0 verification detected the following missing tools:

- **Docker Desktop (`docker`):** Not installed (`C:\Program Files\Docker` absent).
- **Windows Subsystem for Linux (`wsl`):** Not installed (`wsl.exe` installed shell stub reports WSL is not enabled).
- **PostgreSQL (`psql` / `pg_dump`):** Not installed (`C:\Program Files\PostgreSQL` absent).
- **Redis (`redis-server` / `redis-cli`):** Not installed.

### Installing Required Staging Infrastructure on Windows

In an **elevated Administrator PowerShell** terminal:

```powershell
# 1. Enable WSL 2 (reboot if prompted)
wsl --install

# 2. Install Docker Desktop (includes Docker Compose v2)
winget install -e --id Docker.DockerDesktop
```

Launch **Docker Desktop** from the Start menu and wait until the engine status shows running (`docker info` succeeds).

*(Optional alternative without Docker: install PostgreSQL 15+ via `winget install PostgreSQL.PostgreSQL.16` and Redis/Memurai Developer, then set `DATABASE_URL` and `REDIS_URL` in `.env`.)*

---

## 2. Configure Staging Environment Variables

Create a local `.env` file in the repository root from `.env.example` (never commit `.env` to Git):

```powershell
Copy-Item .env.example .env
```

Edit `.env` with strong generated staging secrets:

```powershell
# Example secret generation in PowerShell
.\venv\Scripts\python.exe -c "import secrets; print('SECRET_KEY=' + secrets.token_urlsafe(64))"
```

Required staging values in `.env`:

- `ENVIRONMENT=staging`
- `POSTGRES_USER=smartattend`
- `POSTGRES_PASSWORD=<strong-owner-password>`
- `POSTGRES_DB=smartattend_db`
- `POSTGRES_APP_USER=smartattend_app`
- `POSTGRES_APP_PASSWORD=<strong-app-password>`
- `REDIS_PASSWORD=<strong-redis-password>`
- `SECRET_KEY=<64-char-random-secret>`
- `CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`
- `NEXT_PUBLIC_API_URL=http://localhost:8000`
- `NEXT_PUBLIC_APP_URL=http://localhost:3000`
- `COOKIE_SECURE=false` *(for plain HTTP localhost; set `true` behind HTTPS)*

---

## 3. Staging Lifecycle Commands (Windows PowerShell)

### Start the Full Staging Stack

```powershell
docker compose up -d --build
```

Startup sequence orchestrated by `docker-compose.yml`:
1. `db` (PostgreSQL 15) initializes schema owner (`smartattend`) and non-owner `NOBYPASSRLS` application role (`smartattend_app` via `scripts/postgres/01_init_roles.sh`).
2. `redis` (Redis 7 with AOF persistence and password auth) becomes healthy.
3. `migrate` executes `alembic upgrade head` using schema-owner credentials and exits `0`.
4. `backend` starts FastAPI connecting as non-owner `smartattend_app` with `STRICT_DB_CHECK=true` and `REDIS_REQUIRED=true`.
5. `frontend` starts Next.js once `backend` passes `/health`.

### Check Container Status & Health Endpoints

```powershell
docker compose ps
Invoke-RestMethod http://localhost:8000/health/live
Invoke-RestMethod http://localhost:8000/health/db
Invoke-RestMethod http://localhost:8000/health/redis
Invoke-RestMethod http://localhost:8000/health
```

### View Logs

```powershell
docker compose logs -f --tail=100 backend frontend db redis
```

### Run Migrations Manually

```powershell
docker compose run --rm migrate
```

### Inspect PostgreSQL (Schema, Roles, RLS Policies & NSIT Data)

```powershell
docker compose exec db psql -U smartattend -d smartattend_db -c "SELECT version_num FROM alembic_version;"
docker compose exec db psql -U smartattend -d smartattend_db -c "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;"
docker compose exec db psql -U smartattend -d smartattend_db -c "SELECT slug, status FROM institutions;"
```

### Inspect Redis 7+

```powershell
docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" PING'
docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" INFO persistence'
```

### Stop or Restart Services

```powershell
docker compose restart backend frontend
docker compose down
# To remove volumes during a clean wipe only:
# docker compose down -v
```
