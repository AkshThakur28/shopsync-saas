import logging
import secrets
from typing import List, Optional, Union
from cryptography.fernet import Fernet
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_log = logging.getLogger("shopsync.config")


def _is_unset(value: Optional[str]) -> bool:
    """Treat blanks and the .env.example placeholders as 'not configured'."""
    return not value or not value.strip() or value.startswith(("replace-with", "your_"))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "backend/.env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    PROJECT_NAME: str = "ShopSync SaaS"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Security & JWT
    SECRET_KEY: str = ""
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # Fernet key (32 url-safe base64-encoded bytes) protecting Shopify tokens at rest
    SHOPIFY_ENCRYPTION_KEY: str = ""

    # Database
    # Defaults to SQLite for a zero-setup look around. SQLite has no Row-Level
    # Security; use PostgreSQL to run the project as designed.
    DATABASE_URL: str = "sqlite+aiosqlite:///./shopsync.db"
    DATABASE_ECHO: bool = False
    # Optional schema-owner URL used only by Alembic (the API never connects with it)
    MIGRATION_DATABASE_URL: Optional[str] = None
    TEST_DATABASE_URL: Optional[str] = None

    # Frontend & CORS
    FRONTEND_URL: str = "http://localhost:3000"
    FRONTEND_ORIGINS: Union[List[str], str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ]

    @field_validator("FRONTEND_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            return v
        return ["http://localhost:5173", "http://localhost:3000"]

    # Shopify App Integration
    SHOPIFY_CLIENT_ID: str = ""
    SHOPIFY_CLIENT_SECRET: str = ""
    SHOPIFY_SCOPES: str = "read_products,read_orders,read_customers"
    SHOPIFY_API_VERSION: str = "2026-10"
    SHOPIFY_REDIRECT_URI: str = "http://localhost:8000/api/v1/stores/shopify/callback"

    # SMTP Email Configuration
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM_EMAIL: str = "noreply@shopsync.local"
    SMTP_USE_TLS: bool = True

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() == "production"

    @property
    def shopify_configured(self) -> bool:
        return bool(self.SHOPIFY_CLIENT_ID and self.SHOPIFY_CLIENT_SECRET)

    @model_validator(mode="after")
    def _require_secrets(self) -> "Settings":
        """
        Never run on a publicly known key. Production refuses to start without real
        secrets; development falls back to a random key that lasts for this process.
        """
        generators = {
            "SECRET_KEY": lambda: secrets.token_urlsafe(32),
            "SHOPIFY_ENCRYPTION_KEY": lambda: Fernet.generate_key().decode(),
        }
        for name, generate in generators.items():
            if not _is_unset(getattr(self, name)):
                continue
            if self.is_production:
                raise ValueError(f"{name} must be set when ENVIRONMENT=production")
            _log.warning(
                "%s is not set: using a temporary key. Sessions and stored Shopify "
                "tokens will not survive a restart.",
                name,
            )
            setattr(self, name, generate())

        for name in ("SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"):
            if _is_unset(getattr(self, name)):
                setattr(self, name, "")
        return self


settings = Settings()
