import os
import re
import urllib.parse
from dotenv import load_dotenv

# Load .env file from root or local dir if present
load_dotenv()


def _sanitize_db_url(db_url: str) -> str:
    db_url = db_url.strip().strip('"').strip("'").strip()
    if "://" in db_url and db_url.lower().startswith("postgres"):
        scheme_end = db_url.index("://") + 3
        prefix = db_url[:scheme_end]
        rest = db_url[scheme_end:]
        if "@" in rest:
            userinfo, host_and_rest = rest.rsplit("@", 1)
            host_and_rest = re.sub(
                r"^([^/:?\[]+|\[[^\]]+\]):(?=(?:/|\?|$))",
                r"\1",
                host_and_rest,
            )
            if ":" in userinfo:
                user, raw_pwd = userinfo.split(":", 1)
                if raw_pwd.startswith("[") and raw_pwd.endswith("]"):
                    raw_pwd = raw_pwd[1:-1]
                unquoted = urllib.parse.unquote(raw_pwd)
                encoded_pwd = urllib.parse.quote_plus(unquoted)
                db_url = f"{prefix}{user}:{encoded_pwd}@{host_and_rest}"
            else:
                db_url = f"{prefix}{userinfo}@{host_and_rest}"
        else:
            rest = re.sub(
                r"^([^/:?\[]+|\[[^\]]+\]):(?=(?:/|\?|$))",
                r"\1",
                rest,
            )
            db_url = f"{prefix}{rest}"

    if db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif db_url.startswith("postgresql://") and not db_url.startswith("postgresql+"):
        db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    elif db_url == "sqlite:///./smartattend.db":
        if not os.path.exists("smartattend.db") and os.path.exists(os.path.join("..", "smartattend.db")):
            parent_db = os.path.abspath(os.path.join("..", "smartattend.db")).replace("\\", "/")
            db_url = f"sqlite:///{parent_db}"
    return db_url


class Settings:
    PROJECT_NAME: str = "SmartAttend SaaS API"
    VERSION: str = "2.0.0"
    API_V1_STR: str = "/api/v1"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    INVITE_TOKEN_EXPIRE_HOURS: int = 72
    QR_ROTATION_SECONDS: int = 15
    QR_CLOCK_SKEW_WINDOWS: int = 0
    QR_BOUNDARY_GRACE_SECONDS: int = 3
    SECRET_KEY: str = ""
    DATABASE_URL: str = ""
    REDIS_URL: str = ""
    ENVIRONMENT: str = "development"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"
    CORS_ORIGINS: list = []

    def __init__(self):
        self.ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
        self.COOKIE_SECURE = os.getenv(
            "COOKIE_SECURE",
            "true" if self.ENVIRONMENT == "production" else "false",
        ).strip().lower() == "true"
        default_samesite = "none" if (self.ENVIRONMENT == "production" and self.COOKIE_SECURE) else "lax"
        raw_samesite = os.getenv("COOKIE_SAMESITE", default_samesite).strip().lower()
        self.COOKIE_SAMESITE = raw_samesite if raw_samesite in ("lax", "strict", "none") else "lax"
        if self.COOKIE_SAMESITE == "none" and not self.COOKIE_SECURE:
            self.COOKIE_SAMESITE = "lax"

        secret = os.getenv("SECRET_KEY", "").strip()
        if not secret:
            raise RuntimeError("SECRET_KEY environment variable is required")
        self.SECRET_KEY = secret

        raw_db_url = os.getenv("DATABASE_URL", "").strip()
        if not raw_db_url:
            if self.ENVIRONMENT == "production":
                raise RuntimeError("DATABASE_URL environment variable is required in production")
            raw_db_url = "sqlite:///./smartattend.db"

        db_url = _sanitize_db_url(raw_db_url)
        if self.ENVIRONMENT == "production" and db_url.startswith("sqlite"):
            raise RuntimeError("SQLite is not permitted in production. Configure a PostgreSQL DATABASE_URL.")

        self.DATABASE_URL = db_url
        self.REDIS_URL = os.getenv("REDIS_URL", "").strip()

        self.ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
        self.REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))
        self.INVITE_TOKEN_EXPIRE_HOURS = int(os.getenv("INVITE_TOKEN_EXPIRE_HOURS", "72"))
        self.QR_ROTATION_SECONDS = 15  # Fixed 15-second rotation window
        self.QR_CLOCK_SKEW_WINDOWS = int(os.getenv("QR_CLOCK_SKEW_WINDOWS", "0"))
        self.QR_BOUNDARY_GRACE_SECONDS = int(os.getenv("QR_BOUNDARY_GRACE_SECONDS", "3"))

        default_cors = (
            "http://localhost:3000,http://127.0.0.1:3000"
            if self.ENVIRONMENT != "production"
            else ""
        )
        self.CORS_ORIGINS = [
            origin.strip()
            for origin in os.getenv("CORS_ORIGINS", default_cors).split(",")
            if origin.strip()
        ]


settings = Settings()
