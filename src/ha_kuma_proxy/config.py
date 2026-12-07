from pathlib import Path
from typing import Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ha_bearer_token: SecretStr
    ha_base_url: str
    uk_v2_base_url: str
    uk_v2_api_key: SecretStr
    database_url: str = "sqlite:///data/ha-kuma.db"
    sync_interval_seconds: int = Field(300, ge=30)
    reconcile_interval_seconds: int = Field(60, ge=10)
    request_timeout_seconds: int = Field(20, ge=1, le=120)
    api_listen_address: str = "127.0.0.1"
    api_port: int = Field(8000, ge=1, le=65535)
    static_dir: Path = Path("frontend/dist")
    log_level: str = "INFO"

    @field_validator("ha_base_url", "uk_v2_base_url")
    @classmethod
    def base_url(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (parsed.scheme not in {"http", "https"} or not parsed.hostname
                or parsed.username or parsed.password or parsed.query or parsed.fragment):
            raise ValueError("Use an HTTP(S) base URL without credentials, query, or fragment")
        return value.rstrip("/")

    @field_validator("ha_bearer_token", "uk_v2_api_key")
    @classmethod
    def nonempty_secret(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().strip():
            raise ValueError("A nonempty credential is required")
        return value

    @model_validator(mode="after")
    def sqlite_only(self) -> Self:
        if not self.database_url.startswith("sqlite:///"):
            raise ValueError("DATABASE_URL must use a local SQLite file")
        return self
