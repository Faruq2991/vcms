"""
Application configuration loaded from environment variables.
Uses pydantic-settings for type validation and documentation.
"""
from functools import lru_cache
from typing import List, Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # --- App ---
    APP_NAME: str = "D Odogwu"  # what users see; the frontend's copy is in src/components/Brand.tsx
    ENVIRONMENT: str = "production"

    # --- Database ---
    DATABASE_URL: str

    # --- JWT / Auth ---
    SECRET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ALGORITHM: str = "HS256"

    # --- Admin seed ---
    ADMIN_EMAIL: str = "admin@vcms.local"
    ADMIN_PASSWORD: str
    ADMIN_FULL_NAME: str = "System Administrator"

    # --- CORS ---
    CORS_ORIGINS: str = "http://localhost,http://localhost:3000"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    # --- Files ---
    UPLOAD_DIR: str = "/app/uploads"
    MAX_UPLOAD_SIZE_MB: int = 20

    # Optional S3
    S3_BUCKET: str = ""
    S3_ENDPOINT: str = ""
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    S3_REGION: str = "us-east-1"

    # --- Email (leave SMTP_HOST empty to turn email off) ---
    APP_URL: str = "http://localhost"  # where people open the app; used in emailed links
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_SECURITY: Literal["starttls", "ssl", "none"] = "starttls"
    EMAIL_FROM: str = ""

    @property
    def email_enabled(self) -> bool:
        return bool(self.SMTP_HOST)

    # --- Two-factor ---
    REQUIRE_TWO_FACTOR: bool = True  # for owners and the platform admin; optional for everyone else

    # --- Shipments ---
    STUCK_AFTER_HOURS: int = 24  # time in one stage before a shipment is flagged as stuck

    # --- Webhooks ---
    WEBHOOK_SECRET: str = ""

    @field_validator("APP_URL")
    @classmethod
    def no_trailing_slash(cls, v: str) -> str:
        return v.rstrip("/")

    @field_validator("SECRET_KEY")
    @classmethod
    def secret_key_must_be_strong(cls, v: str) -> str:
        if len(v) < 32:
            raise ValueError("SECRET_KEY must be at least 32 characters")
        return v

    @field_validator("ADMIN_PASSWORD")
    @classmethod
    def admin_password_strength(cls, v: str) -> str:
        if len(v) < 12:
            raise ValueError("ADMIN_PASSWORD must be at least 12 characters")
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
