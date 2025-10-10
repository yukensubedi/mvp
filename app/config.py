"""Application configuration models and helpers."""
from __future__ import annotations

import secrets
from functools import lru_cache
from typing import Optional

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration values sourced from environment variables."""

    project_name: str = Field(default="MVP API", validation_alias="PROJECT_NAME")
    secret_key: SecretStr = Field(
        default_factory=lambda: SecretStr(secrets.token_urlsafe(32)),
        validation_alias="SECRET_KEY",
    )
    algorithm: str = Field(default="HS256", validation_alias="ALGORITHM")
    access_token_expire_minutes: int = Field(
        default=60, validation_alias="ACCESS_TOKEN_EXPIRE_MINUTES"
    )
    database_url: str = Field(
        default="sqlite:///./app.db", validation_alias="DATABASE_URL"
    )
    environment: Optional[str] = Field(
        default="development", validation_alias="ENVIRONMENT"
    )

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


@lru_cache
def get_settings() -> Settings:
    """Return a cached settings object."""

    return Settings()


settings = get_settings()
