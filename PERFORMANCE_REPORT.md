# SmartAttend SaaS — Performance & Scalability Report

## 1. Benchmark Methodology

Benchmarks were executed using `.\venv\Scripts\python.exe scripts/benchmark_scale.py` against an isolated temporary SQLite database across three academic data scale tiers (`500`, `1,500`, and `3,000` enrolled students with `500`, `5,000`, and `20,000` historical attendance records).

All operations ran through the FastAPI application (`TestClient`) and production service functions without bypassing authentication, cryptographic verification, or batched query paths.

---

## 2. Measured Latency & Throughput

| Metric | 500 Students / 500 Records | 1,500 Students / 5,000 Records | 3,000 Students / 20,000 Records |
|---|---:|---:|---:|
| Dataset seed duration | `1.31 s` | `2.38 s` | `2.20 s` |
| `GET /api/v1/dashboard/student` (mean / p95) | `32.11 ms` / `44.86 ms` | `23.80 ms` / `35.97 ms` | `34.73 ms` / `39.99 ms` |
| `GET /api/v1/dashboard/admin` (mean / p95) | `52.61 ms` / `90.39 ms` | `80.00 ms` / `154.52 ms` | `135.01 ms` / `189.97 ms` |
| `GET /rotating-token` 15s QR + presence code (mean / p95) | `16.15 ms` / `28.93 ms` | `9.22 ms` / `12.15 ms` | `15.54 ms` / `25.89 ms` |
| 50 concurrent `/attendance/mark` scans (16 threads) | `50/50` OK · `4177.14 ms` total (p95 `2190.81 ms`) | `50/50` OK · `1159.99 ms` total (p95 `500.36 ms`) | `50/50` OK · `1520.18 ms` total (p95 `644.14 ms`) |
| Excel attendance matrix export (`openpyxl`) | `1705.76 ms` (`21,281 B`) | `3680.08 ms` (`66,985 B`) | `1953.90 ms` (`151,591 B`) |
| Bulk 250-row CSV onboarding (`execute_bulk_import_job`) | `3736.59 ms` (`250` created) | `3191.44 ms` (`250` created) | `1021.01 ms` (`250` created) |

---

## 3. Architectural Optimizations Implemented

1. **Batched N+1-Free Reporting & Dashboards (`backend/app/services/report_service.py`):**
   - Student and institution admin dashboards aggregate conducted lectures, session IDs, and present counts via `IN (...)` batch queries rather than per-student or per-subject loops. Student dashboard stays flat at `~24-35 ms` mean even at `20,000` records.
2. **Scoped Composite Indexes (`backend/alembic/versions/002_multi_tenant_saas.py`):**
   - Tenant-owned indexes include `(institution_id, ...)` across `attendance_records`, `attendance_sessions`, `students`, `devices`, `institution_memberships`, and `session_presence_windows`.
3. **Bulk Import Rate-Limit Separation (`backend/app/services/onboarding_service.py`, `bulk_import_service.py`):**
   - Interactive single invitations enforce per-institution hourly throttling (`30/hr`), while validated admin bulk CSV/Excel jobs bypass the interactive 30-invite cap (`bypass_rate_limit=True`), allowing `250/250` bulk rows to import cleanly per batch without false `429` rejections.
4. **Redis Multi-Worker Coordination (`backend/app/services/redis_service.py`):**
   - Live 15-second classroom presence codes (`presence:{session_id}:{window_index}`), distributed rate limits, and cross-worker WebSocket broadcasts can run shared via `REDIS_URL` with transparent single-process fallback.

---

## 4. Environment Notes
- Measurements above were captured on a local Windows environment with SQLite (without live PostgreSQL or Redis processes installed locally). Production multi-replica deployments over PostgreSQL (`pool_size=20`, `max_overflow=30`) + Redis are expected to avoid SQLite single-writer lock contention seen during the initial Tier-1 JIT warm-up burst.
