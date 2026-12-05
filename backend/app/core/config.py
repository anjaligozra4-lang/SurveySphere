from functools import lru_cache
from pathlib import Path
from typing import List
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]

DEFAULT_ASYNC_DATABASE_URL = "postgresql+asyncpg://postgres:CHANGE_ME@127.0.0.1:5432/surveysphere"
DEFAULT_SYNC_DATABASE_URL = "postgresql+psycopg://postgres:CHANGE_ME@127.0.0.1:5432/surveysphere"


def normalize_postgres_url(url: str, driver: str) -> str:
    """Normalize Render/PostgreSQL connection strings to the expected SQLAlchemy driver scheme."""
    cleaned = url.strip()
    if not cleaned:
        return cleaned

    for prefix in (
        "postgres://",
        "postgresql://",
        "postgresql+asyncpg://",
        "postgresql+psycopg://",
        "postgresql+psycopg2://",
    ):
        if cleaned.startswith(prefix):
            cleaned = f"postgresql+{driver}://{cleaned[len(prefix):]}"
            break

    if "?" in cleaned:
        parsed = urlparse(cleaned)
        clean_query = parsed.query.lstrip("?&")
        query_items = parse_qsl(clean_query, keep_blank_values=True)
        deduped: dict[str, str] = {}
        for k, v in query_items:
            clean_key = k.lstrip("?&")
            if not clean_key:
                continue
            if clean_key not in deduped or (not deduped[clean_key] and v):
                deduped[clean_key] = v

        if driver == "asyncpg":
            deduped.pop("channel_binding", None)
            sslmode_val = deduped.pop("sslmode", None)
            if "ssl" not in deduped and sslmode_val:
                deduped["ssl"] = sslmode_val

        updated_items = list(deduped.items())
        cleaned = urlunparse(parsed._replace(query=urlencode(updated_items)))

    return cleaned


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    APP_NAME: str = "SurveySphere"
    APP_ENV: str = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"
    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_CORS_ORIGINS: List[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Database (PostgreSQL 18 / Render PostgreSQL)
    DATABASE_URL: str = DEFAULT_ASYNC_DATABASE_URL
    SYNC_DATABASE_URL: str = DEFAULT_SYNC_DATABASE_URL

    # JWT & Auth
    JWT_SECRET_KEY: str = "change-me-in-env-min-32-chars-access"
    JWT_REFRESH_SECRET_KEY: str = "change-me-in-env-min-32-chars-refresh"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 20
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    REMEMBER_ME_REFRESH_DAYS: int = 30
    PASSWORD_RESET_EXPIRE_MINUTES: int = 30
    TASK_START_REMINDER_HOURS: int = 24
    TASK_DEADLINE_REMINDER_HOURS: int = 24

    # Rate Limiting
    LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = 5
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = 300

    # Admin Bootstrap
    INITIAL_ADMIN_EMAIL: str = "admin@surveysphere.local"
    INITIAL_ADMIN_PASSWORD: str = ""
    INITIAL_ADMIN_NAME: str = "System Administrator"

    # Storage
    UPLOAD_DIR: str = "storage/uploads"
    MAX_UPLOAD_SIZE_MB: int = 10

    # Configurable AI Provider (connect later)
    AI_ENABLED: bool = False
    AI_PROVIDER: str = "openai_compatible"
    AI_API_KEY: str = ""
    AI_MODEL: str = "gpt-4o-mini"
    AI_BASE_URL: str = "https://api.openai.com/v1"
    AI_TIMEOUT_SECONDS: int = 30

    # Configurable SMTP (connect later)
    SMTP_ENABLED: bool = False
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    EMAIL_FROM: str = "noreply@surveysphere.local"
    SMTP_USE_TLS: bool = True

    # Data Retention
    LOCATION_HISTORY_RETENTION_DAYS: int = 90
    AUDIT_LOG_RETENTION_DAYS: int = 365

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors(cls, value: object) -> List[str]:
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                import json
                return json.loads(stripped)
            return [item.strip() for item in stripped.split(",") if item.strip()]
        if isinstance(value, list):
            return value
        return ["http://localhost:5173"]

    @model_validator(mode="after")
    def normalize_database_urls(self) -> "Settings":
        has_explicit_async = "DATABASE_URL" in self.model_fields_set and bool(self.DATABASE_URL.strip())
        has_explicit_sync = "SYNC_DATABASE_URL" in self.model_fields_set and bool(
            self.SYNC_DATABASE_URL.strip()
        )

        if has_explicit_async:
            raw_async = self.DATABASE_URL
            self.DATABASE_URL = normalize_postgres_url(raw_async, "asyncpg")
            if not has_explicit_sync:
                self.SYNC_DATABASE_URL = normalize_postgres_url(raw_async, "psycopg")
        elif has_explicit_sync:
            self.SYNC_DATABASE_URL = normalize_postgres_url(self.SYNC_DATABASE_URL, "psycopg")
            self.DATABASE_URL = normalize_postgres_url(self.SYNC_DATABASE_URL, "asyncpg")

        if has_explicit_sync:
            self.SYNC_DATABASE_URL = normalize_postgres_url(self.SYNC_DATABASE_URL, "psycopg")

        if self.APP_ENV.strip().lower() == "production":
            insecure_defaults = {
                "",
                "change-me-in-env-min-32-chars-access",
                "change-me-in-env-min-32-chars-refresh",
            }
            if (
                self.JWT_SECRET_KEY.strip() in insecure_defaults
                or len(self.JWT_SECRET_KEY.strip()) < 32
            ):
                raise ValueError(
                    "Production configuration error: JWT_SECRET_KEY must be set to a persistent secret of at least 32 characters."
                )
            if (
                self.JWT_REFRESH_SECRET_KEY.strip() in insecure_defaults
                or len(self.JWT_REFRESH_SECRET_KEY.strip()) < 32
            ):
                raise ValueError(
                    "Production configuration error: JWT_REFRESH_SECRET_KEY must be set to a persistent secret of at least 32 characters."
                )
            if self.SMTP_ENABLED and (not self.SMTP_HOST.strip() or not self.EMAIL_FROM.strip()):
                raise ValueError(
                    "Production configuration error: SMTP_HOST and EMAIL_FROM are required when SMTP_ENABLED is true."
                )
            frontend_lower = self.FRONTEND_URL.strip().lower()
            if (
                not frontend_lower.startswith(("https://", "http://"))
                or "localhost" in frontend_lower
                or "127.0.0.1" in frontend_lower
            ):
                raise ValueError(
                    "Production configuration error: FRONTEND_URL must be a public non-localhost URL."
                )

        return self

    @property
    def upload_path(self) -> Path:
        path = Path(self.UPLOAD_DIR)
        if not path.is_absolute():
            path = BASE_DIR / path
        path.mkdir(parents=True, exist_ok=True)
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
