import os
import traceback
from typing import Optional
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query, status, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.database import engine, SessionLocal, get_db, set_tenant_context, clear_tenant_context
from app.api.v1.router import api_router
from app.services.seed_service import seed_database, bootstrap_platform_admin
from app.services.redis_service import redis_coordinator
from app.services.rate_limiter import (
    attendance_rate_limiter, auth_rate_limiter, invite_rate_limiter,
)
from app.websocket.manager import ws_manager
from app.auth.security import decode_access_token
from app.models.schema import (
    User, UserSession, AttendanceSession,
    Institution, InstitutionStatus, InstitutionMembership, MembershipRole, MembershipStatus,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(">> SmartAttend SaaS API starting...", flush=True)
    sync_redis = redis_coordinator.connect_sync()
    if sync_redis is not None:
        attendance_rate_limiter.attach_redis(sync_redis)
        auth_rate_limiter.attach_redis(sync_redis)
        invite_rate_limiter.attach_redis(sync_redis)
        await redis_coordinator.start_pubsub_listener(ws_manager)
        print(">> Redis rate limiting and WebSocket pub/sub active.", flush=True)

    # Optional explicit environment-driven Platform Admin bootstrap (never hardcoded)
    if os.getenv("BOOTSTRAP_ADMIN_EMAIL") and os.getenv("BOOTSTRAP_ADMIN_PASSWORD"):
        bs_db = SessionLocal()
        try:
            bootstrap_platform_admin(bs_db)
        except Exception as bs_err:
            print(f">> Startup warning during admin bootstrap: {bs_err}", flush=True)
        finally:
            bs_db.close()

    # Only seed demo data in development when explicitly enabled (never run create_all or destructive purges in production)
    if settings.ENVIRONMENT != "production" and os.getenv("ENABLE_DEMO_SEED", "false").lower() == "true":
        db = SessionLocal()
        try:
            seed_database(db)
        except Exception as seed_err:
            print(f">> Startup warning during demo seeding: {seed_err}", flush=True)
        finally:
            db.close()
    print(">> SmartAttend startup complete. Ready to serve requests.", flush=True)
    yield
    await redis_coordinator.stop_pubsub_listener()
    print(">> SmartAttend shutting down.", flush=True)


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    openapi_url=f"{settings.API_V1_STR}/openapi.json" if settings.ENVIRONMENT != "production" else None,
    lifespan=lifespan,
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    err_trace = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    print(f">> Unhandled exception at {request.url.path}: {err_trace}", flush=True)
    origin = request.headers.get("origin")
    headers = {}
    if origin and origin in settings.CORS_ORIGINS:
        headers = {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
        }
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
        headers=headers,
    )


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self)"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=(
        r"http://localhost:\d+|http://127\.0\.0\.1:\d+"
        if settings.ENVIRONMENT != "production"
        else None
    ),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Institution-Id", "X-Device-Token", "X-Device-Secret", "X-Presence-Code"],
    expose_headers=["Content-Disposition"],
)

app.include_router(api_router, prefix=settings.API_V1_STR)


@app.api_route("/", methods=["GET", "HEAD"])
def root():
    return {
        "status": "online",
        "app": settings.PROJECT_NAME,
        "version": settings.VERSION,
    }


@app.get("/health/live")
def health_live():
    return {
        "status": "alive",
        "app": settings.PROJECT_NAME,
        "version": settings.VERSION,
    }


@app.get("/health/db")
def health_db(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
    except Exception:
        return JSONResponse(
            status_code=503,
            content={"status": "unready", "database": "unavailable"},
        )


def _get_redis_readiness():
    ping_result = redis_coordinator.ping_sync()
    redis_required = os.getenv("REDIS_REQUIRED", "false").lower() == "true"
    if ping_result is True:
        return "connected", True
    if ping_result is None:
        return "not_configured", (not redis_required)
    return "unavailable", False


@app.get("/health/redis")
def health_redis():
    redis_state, redis_ok = _get_redis_readiness()
    if redis_ok:
        return {"status": "ready", "redis": redis_state}
    return JSONResponse(
        status_code=503,
        content={"status": "unready", "redis": redis_state},
    )


@app.get("/health")
def health(db: Session = Depends(get_db)):
    db_ok = False
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    redis_state, redis_ok = _get_redis_readiness()
    overall_ok = db_ok and redis_ok
    payload = {
        "status": "healthy" if overall_ok else "unhealthy",
        "database": "connected" if db_ok else "unavailable",
        "redis": redis_state,
    }
    if not overall_ok:
        return JSONResponse(status_code=503, content=payload)
    return payload


@app.websocket("/ws/attendance/{session_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    session_id: int,
    token: Optional[str] = Query(None),
):
    auth_token = websocket.cookies.get("smartattend_session")
    if not auth_token:
        auth_header = websocket.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            auth_token = auth_header.split(" ", 1)[1].strip()
    if not auth_token and token:
        auth_token = token

    if not auth_token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Authentication required")
        return

    payload = decode_access_token(auth_token)
    if not payload or "sub" not in payload or payload.get("scope") == "select_institution":
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid or expired token")
        return

    db = SessionLocal()
    inst_id: Optional[int] = None
    try:
        jti = payload.get("jti")
        if jti:
            revoked = db.query(UserSession).filter(UserSession.jti == jti, UserSession.revoked_at.isnot(None)).first()
            if revoked:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Session revoked")
                return

        user_id = int(payload["sub"])
        user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
        if not user:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="User not found")
            return

        token_inst_id = payload.get("institution_id")
        if token_inst_id is None:
            set_tenant_context(db, None, is_platform_admin=True, local=False)
            active_ms = (
                db.query(InstitutionMembership)
                .join(Institution, Institution.id == InstitutionMembership.institution_id)
                .filter(
                    InstitutionMembership.user_id == user.id,
                    InstitutionMembership.status == MembershipStatus.ACTIVE.value,
                    Institution.status == InstitutionStatus.ACTIVE.value,
                )
                .all()
            )
            if len(active_ms) != 1:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Institution context required")
                return
            inst_id = active_ms[0].institution_id
        else:
            inst_id = int(token_inst_id)

        inst = db.query(Institution).filter(
            Institution.id == inst_id,
            Institution.status == InstitutionStatus.ACTIVE.value,
        ).first()
        if not inst:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Institution inactive")
            return

        set_tenant_context(db, inst_id, is_platform_admin=False, local=False)
        membership = db.query(InstitutionMembership).filter(
            InstitutionMembership.user_id == user.id,
            InstitutionMembership.institution_id == inst_id,
            InstitutionMembership.status == MembershipStatus.ACTIVE.value,
        ).first()
        if not membership or membership.role not in (
            MembershipRole.FACULTY.value,
            MembershipRole.INSTITUTION_ADMIN.value,
            MembershipRole.CLASS_CR.value,
        ):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Only faculty/admin/CR authorized to monitor session")
            return

        session = db.query(AttendanceSession).filter(
            AttendanceSession.id == session_id,
            AttendanceSession.institution_id == inst_id,
        ).first()
        if not session:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Session not found in institution")
            return
        if membership.role == MembershipRole.CLASS_CR.value:
            if session.scheduled_lecture.timetable_entry.class_id != membership.cr_class_id:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Class CR scope mismatch")
                return
    finally:
        clear_tenant_context(db)
        db.close()

    await ws_manager.connect(websocket, session_id, institution_id=inst_id)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, session_id)
