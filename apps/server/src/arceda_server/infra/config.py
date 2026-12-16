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
    storage_dir: Path = Field(default=Path("./data/storage"))
    plugins_dirs: list[Path] = Field(default_factory=lambda: [Path("plugins")])

    auth_mode: Literal["none", "single_user"] = Field(default="none")
    single_user_owner_id: str = Field(default="local-owner")
    single_user_password_hash: str = Field(default="")
    session_secret: str = Field(default="dev-insecure-session-secret-change-in-prod")
    allowed_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    autosave_merge_window_sec: int = Field(default=300)
    autosave_max_count: int = Field(default=20)
