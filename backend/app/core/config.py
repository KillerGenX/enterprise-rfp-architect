"""Application settings loaded from environment variables (Unified Enterprise AI Suite v5.0)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Runtime configuration supporting Public Demo Sandbox & 100% Pure Live BYOK/Vertex AI."""

    app_name: str = "RFP Architect — Enterprise RFP & Solution Architect Copilot"
    app_version: str = "5.0.0"
    app_env: str = "development"
    app_default_mode: Literal["demo", "live"] = "demo"
    cors_origins: str = "http://localhost:3000"

    # Optional server-level fallback
    llm_provider: Literal["gemini", "openai"] = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    openai_base_url: str = "https://api.openai.com/v1"

    # Shared Supabase Suite (enterprise-ai-suite — 100% synced with App #2 AccountPilot!)
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_jwt_secret: str = ""
    vault_master_key: str = "enterprise-rfp-local-dev-master-key-change-in-prod"
    storage_db_path: Path = PROJECT_ROOT / "backend" / "local_workspace.db"

    # Data paths
    data_dir: Path = PROJECT_ROOT / "data"

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_publishable_key)

    @property
    def live_llm_configured(self) -> bool:
        if self.llm_provider == "gemini":
            return bool(self.gemini_api_key)
        return bool(self.openai_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
