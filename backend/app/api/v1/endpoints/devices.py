from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.auth.deps import (
    get_active_institution, get_current_membership,
    require_student, require_faculty,
)
from app.models.schema import Institution, InstitutionMembership
from app.schemas.pydantic_models import (
    DeviceRegisterRequest, DeviceRegisterResponse,
    DeviceStatusResponse, DeviceResetRequest, DeviceResetResponse,
)
from app.services.device_service import (
    register_student_device, get_student_device_status, reset_student_device,
)

router = APIRouter()


@router.post("/register", response_model=DeviceRegisterResponse)
def api_register_device(
    req: DeviceRegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_student),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")
    existing_cookie_token = req.device_token or request.cookies.get("smartattend_device_id")

    res = register_student_device(
        db=db,
        student_user_id=membership.user_id,
        institution_id=institution.id,
        client_ip=client_ip,
        user_agent=user_agent,
        requested_token=existing_cookie_token,
    )

    response.set_cookie(
        key="smartattend_device_id",
        value=res["device_token"],
        max_age=365 * 24 * 3600,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )
    response.set_cookie(
        key="smartattend_device_secret",
        value=res["device_secret"],
        max_age=365 * 24 * 3600,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )
    return res


@router.get("/status", response_model=DeviceStatusResponse)
def api_get_device_status(
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(get_current_membership),
):
    cookie_token = request.headers.get("X-Device-Token") or request.cookies.get("smartattend_device_id")
    cookie_secret = request.headers.get("X-Device-Secret") or request.cookies.get("smartattend_device_secret")

    return get_student_device_status(
        db=db,
        user_id=membership.user_id,
        institution_id=institution.id,
        cookie_token=cookie_token,
        cookie_secret=cookie_secret,
    )


@router.post("/reset", response_model=DeviceResetResponse)
def api_reset_device(
    req: DeviceResetRequest,
    request: Request,
    db: Session = Depends(get_db),
    institution: Institution = Depends(get_active_institution),
    membership: InstitutionMembership = Depends(require_faculty),
):
    client_ip = request.client.host if request.client else "unknown"
    return reset_student_device(
        db=db,
        faculty_user_id=membership.user_id,
        institution_id=institution.id,
        student_id=req.student_id,
        reason=req.reason,
        client_ip=client_ip,
    )
