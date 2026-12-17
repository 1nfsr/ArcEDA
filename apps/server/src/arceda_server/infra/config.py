"""Environment-driven application configuration."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ARCEDA_", env_file=".env", extra="ignore")

    database_url: str = Field(
        default="sqlite:///./data/arceda_dev.db",
        description="PostgreSQL URL in production; SQLite supported for local tests/dev.",
    )
    redis_url: str = Field(default="redis://localhost:6379/0")
    storage_backend: Literal["local", "s3"] = Field(default="local")
    storage_dir: Path = Field(default=Path("./data/storage"))
    s3_endpoint: str = Field(default="")
    s3_bucket: str = Field(default="arceda")
    s3_access_key: str = Field(default="")
    s3_secret_key: str = Field(default="")
    s3_region: str = Field(default="us-east-1")
    plugins_dirs: list[Path] = Field(default_factory=lambda: [Path("plugins")])
    mcp_read_only: bool = Field(default=False)

    auth_mode: Literal["none", "single_user"] = Field(default="none")
    single_user_owner_id: str = Field(default="local-owner")
    single_user_password_hash: str = Field(default="")
    session_secret: str = Field(default="dev-insecure-session-secret-change-in-prod")
    cookie_secure: bool = Field(default=False)
    allowed_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    autosave_merge_window_sec: int = Field(default=300)
    autosave_max_count: int = Field(default=20)

    sim_executor: Literal["local", "celery"] = Field(
        default="local",
        description="Use 'celery' in Compose/multi-node; 'local' runs sandbox in-process.",
    )
    sim_timeout_sec: int = Field(default=60, ge=1, le=300)
    sim_memory_mb: int = Field(default=512, ge=64, le=8192)
    sim_retention_days: int = Field(default=30, ge=1)
    sim_max_per_project: int = Field(default=50, ge=1)
