from datetime import datetime, timezone, timedelta
from typing import Optional, Tuple
import hashlib
import hmac
import secrets
import time
from jose import JWTError, jwt
from passlib.context import CryptContext
from app.config import settings

# Dedicated password hashing context using Bcrypt
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(password: str) -> str:
    """Hash password using Bcrypt with automatic unique salt per password."""
    return pwd_context.hash(password)


def verify_and_check_rehash(plain_password: str, hashed_password: str) -> tuple[bool, bool]:
    """
    Verifies password against stored hash.
    Returns: (is_valid: bool, needs_rehash: bool)
    Supports seamless transparent migration from legacy SHA-256 to Bcrypt.
    """
    if not hashed_password:
        return (False, False)

    if hashed_password.startswith("$2b$") or hashed_password.startswith("$2a$"):
        try:
            is_valid = pwd_context.verify(plain_password, hashed_password)
            needs_rehash = pwd_context.needs_update(hashed_password)
            return (is_valid, needs_rehash)
        except Exception:
            return (False, False)

    salt = "nsit_smartattend_salt_2026"
    legacy_hash = hashlib.sha256((plain_password + salt).encode("utf-8")).hexdigest()
    if legacy_hash == hashed_password:
        return (True, True)

    return (False, False)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    is_valid, _ = verify_and_check_rehash(plain_password, hashed_password)
    return is_valid


def hash_token(raw_token: str) -> str:
    """Computes SHA-256 hex digest for invite, refresh, or session tokens."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    """Generates a cryptographically random refresh token."""
    return f"rtok_{secrets.token_urlsafe(48)}"


def generate_invite_token() -> str:
    """Generates a cryptographically random invitation token."""
    return f"inv_{secrets.token_urlsafe(36)}"


def generate_password_reset_token() -> str:
    """Generates a cryptographically random single-use password reset token."""
    return f"rst_{secrets.token_urlsafe(36)}"


_TEMP_PWD_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_TEMP_PWD_LOWER = "abcdefghijkmnopqrstuvwxyz"
_TEMP_PWD_DIGITS = "23456789"
_TEMP_PWD_SPECIAL = "@#$!%&*?"
_TEMP_PWD_ALL = _TEMP_PWD_UPPER + _TEMP_PWD_LOWER + _TEMP_PWD_DIGITS + _TEMP_PWD_SPECIAL


def generate_temp_password(length: int = 14) -> str:
    """
    Generates a unique, cryptographically secure temporary password using Python `secrets`.
    Excludes ambiguous characters (0/O, 1/l/I) for usability while guaranteeing
    uppercase, lowercase, digit, and special character requirements.
    Always starts with an alphanumeric character so CSV formula-sanitization never
    prepends a quote to the password.
    """
    final_len = max(12, length)
    first_char = secrets.choice(_TEMP_PWD_UPPER + _TEMP_PWD_LOWER + _TEMP_PWD_DIGITS)
    rest = [
        secrets.choice(_TEMP_PWD_UPPER),
        secrets.choice(_TEMP_PWD_LOWER),
        secrets.choice(_TEMP_PWD_DIGITS),
        secrets.choice(_TEMP_PWD_SPECIAL),
    ]
    rest.extend(secrets.choice(_TEMP_PWD_ALL) for _ in range(final_len - 5))
    # Fisher-Yates shuffle on positions 1..N with CSPRNG
    for i in range(len(rest) - 1, 0, -1):
        j = secrets.randbelow(i + 1)
        rest[i], rest[j] = rest[j], rest[i]
    return first_char + "".join(rest)


def validate_password_policy(password: str) -> Optional[str]:
    """
    Validates password against SmartAttend security policy.
    Returns None if valid, or a human-readable error message if invalid.
    """
    if not password or len(password) < 8:
        return "Password must be at least 8 characters long."
    if len(password) > 128:
        return "Password must not exceed 128 characters."
    if not any(c.isupper() for c in password):
        return "Password must include at least one uppercase letter."
    if not any(c.islower() for c in password):
        return "Password must include at least one lowercase letter."
    if not any(c.isdigit() for c in password):
        return "Password must include at least one number."
    if not any(not c.isalnum() for c in password):
        return "Password must include at least one special character."
    return None


def sanitize_csv_cell(value: object) -> str:
    """
    Neutralizes spreadsheet formula injection (CSV/Excel injection) by prefixing
    dangerous leading characters (=, +, -, @, tab, CR) with a single quote.
    """
    if value is None:
        return ""
    s = str(value)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    if expires_delta:
        expire = now_utc + expires_delta
    else:
        expire = now_utc + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.setdefault("jti", secrets.token_urlsafe(16))
    to_encode.setdefault("scope", "access")
    to_encode.update({"iat": int(now_utc.timestamp()), "exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except JWTError:
        return None


def generate_secure_session_token() -> str:
    """Generates a cryptographically random internal session identifier."""
    return f"sec_tok_{secrets.token_urlsafe(32)}"


def generate_device_token() -> str:
    """Generates a cryptographically random device token identifier."""
    return f"dev_{secrets.token_hex(16)}"


def generate_device_secret() -> str:
    """Generates a cryptographically secure random device secret bound to trusted hardware."""
    return f"dsec_{secrets.token_urlsafe(32)}"


def hash_device_secret(secret: str) -> str:
    """Computes SHA-256 hash of device secret for safe storage without storing plaintext."""
    if not secret:
        return ""
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def verify_device_secret(plain_secret: str, stored_hash: str) -> bool:
    """Constant-time verification of device secret against stored hash."""
    if not plain_secret or not stored_hash:
        return False
    computed = hash_device_secret(plain_secret)
    return secrets.compare_digest(computed, stored_hash)


def generate_presence_code(length: int = 4) -> str:
    """Generates a cryptographically random numeric classroom presence code (4 digits)."""
    return f"{secrets.randbelow(9000) + 1000}"


def verify_presence_code(attempt: Optional[str], actual: Optional[str]) -> bool:
    """Constant-time verification of classroom presence challenge code."""
    if not attempt or not actual:
        return False
    return secrets.compare_digest(attempt.strip(), actual.strip())


def get_qr_window_info(window_seconds: int = 15, now_ts: Optional[float] = None) -> dict:
    """Returns deterministic server-time 15-second window index and remaining seconds."""
    ts = float(now_ts) if now_ts is not None else time.time()
    window_index = int(ts // window_seconds)
    window_start_ts = window_index * window_seconds
    window_end_ts = (window_index + 1) * window_seconds
    seconds_remaining = max(0, int(window_end_ts - ts))
    return {
        "server_time": int(ts),
        "window_index": window_index,
        "window_seconds": window_seconds,
        "window_start": window_start_ts,
        "window_end": window_end_ts,
        "seconds_remaining": seconds_remaining,
    }


def generate_rotating_qr_token(
    session_id: int,
    window_seconds: int = 15,
    now_ts: Optional[float] = None,
) -> str:
    """
    Generates a cryptographically signed time-sliced rotating QR token.
    Token format: rot_{session_id}_{window_index}_{signature}
    """
    ts = float(now_ts) if now_ts is not None else time.time()
    window_idx = int(ts // window_seconds)
    message = f"{session_id}:{window_idx}".encode("utf-8")
    sig = hmac.new(settings.SECRET_KEY.encode("utf-8"), message, hashlib.sha256).hexdigest()[:16]
    return f"rot_{session_id}_{window_idx}_{sig}"


def verify_rotating_qr_token_details(
    token_str: str,
    window_seconds: int = 15,
    max_skew_windows: int = 0,
    boundary_grace_seconds: int = 3,
    now_ts: Optional[float] = None,
) -> Optional[Tuple[int, int]]:
    """
    Verifies a rotating QR token and returns (session_id, token_window_index) if valid.
    Enforces server-time window validity with an optional small transit grace (default 3s)
    immediately after a 15-second window boundary, never accepting future or stale windows.
    """
    if not token_str or not token_str.startswith("rot_"):
        return None
    try:
        parts = token_str.split("_")
        if len(parts) != 4:
            return None
        _, session_id_str, token_window_str, sig = parts
        session_id = int(session_id_str)
        token_window = int(token_window_str)

        ts = float(now_ts) if now_ts is not None else time.time()
        current_window = int(ts // window_seconds)

        if token_window > current_window:
            if (token_window - current_window) > max_skew_windows:
                return None
        elif token_window < current_window:
            window_end_ts = (token_window + 1) * window_seconds
            in_grace = (current_window - token_window == 1) and ((ts - window_end_ts) <= boundary_grace_seconds)
            if not in_grace and (current_window - token_window) > max_skew_windows:
                return None

        message = f"{session_id}:{token_window}".encode("utf-8")
        expected_sig = hmac.new(settings.SECRET_KEY.encode("utf-8"), message, hashlib.sha256).hexdigest()[:16]
        if hmac.compare_digest(sig, expected_sig):
            return (session_id, token_window)
        return None
    except Exception:
        return None


def verify_rotating_qr_token(
    token_str: str,
    window_seconds: int = 15,
    max_skew_windows: int = 1,
    now_ts: Optional[float] = None,
) -> Optional[int]:
    """
    Backward-compatible helper returning session_id if rotating QR token is valid.
    """
    res = verify_rotating_qr_token_details(
        token_str,
        window_seconds=window_seconds,
        max_skew_windows=max_skew_windows,
        now_ts=now_ts,
    )
    return res[0] if res else None
