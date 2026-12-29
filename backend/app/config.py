"""Settings read from the environment, the one home for configuration.

Locally they come from the repository's `.env` (copy `.env.example`); in
Docker Compose and on the server, from the container's environment.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    # Require an explicit URL to avoid connecting to the wrong database.
    database_url: str

    # Tests and CI can use mock responses without OpenAI credentials.
    model_provider: Literal["openai", "mock"] = "openai"
    openai_api_key: SecretStr | None = None
    model_name: str = "gpt-6.1-terra"
    # The embedding output must match the 768-dimensional database column.
    embedding_model: str = "text-embedding-3-small"

    redis_url: str = "redis://localhost:6379/0"
    upload_dir: str = "uploads"
    # Limit model costs if an account is compromised.
    upload_limit_per_day: int = Field(default=50, ge=1)

    session_hours: int = 12
    # Localhost supports secure cookies even during HTTP development.
    session_cookie_secure: bool = True

    seed_password: str | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
