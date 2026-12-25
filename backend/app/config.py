"""Settings read from the environment, the one home for configuration.

Locally they come from the repository's `.env` (copy `.env.example`); in
Docker Compose and on the server, from the container's environment.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    # SQLAlchemy URL, for example postgresql+psycopg://careloop@localhost:5432/careloop. A
    # database that needs a password gets it after the user, in .env only, never a committed file.
    # No default: a missing value must fail loudly, not connect somewhere unexpected.
    database_url: str

    # Which backend app/model_client.py uses: "vertex" calls Gemini on Vertex AI,
    # "mock" returns canned answers with no credentials (unit tests and CI).
    model_provider: Literal["vertex", "mock"] = "vertex"
    # The Google Cloud project billed for Vertex AI. Required when model_provider is
    # "vertex"; credentials come from Application Default Credentials, never a key file.
    google_cloud_project: str | None = None
    # The Vertex AI region; "global" routes to any region that has capacity.
    google_cloud_location: str = "global"
    model_name: str = "gemini-3.5-flash-lite"
    # The Vertex AI model that embeds document chunks and search queries for retrieval
    # (decision sbhargava24/009). Its vectors are cut to 768 numbers, the column's size.
    embedding_model: str = "gemini-embedding-001"
    # Where the embedding model runs. Vertex AI does not serve gemini-embedding-001 at
    # "global" (HTTP 404), and serves Gemini 3.5 Flash-Lite only there (ymarwaha/002), so
    # embeddings need their own location (decision sbhargava24/017).
    google_cloud_embedding_location: str = "us-central1"

    # The Redis that holds the queue of documents to read (app/queue.py).
    redis_url: str = "redis://localhost:6379/0"
    # Where uploaded files are stored. In Docker Compose, the `uploads` volume.
    upload_dir: str = "uploads"
    # How many documents one user may upload in any 24 hours (app/documents.py). It caps
    # what one account, or a stolen session, can spend on the model.
    upload_limit_per_day: int = Field(default=50, ge=1)

    # How long a sign-in lasts (app/auth.py). Logging out ends it sooner.
    session_hours: int = 12
    # Send the session cookie over HTTPS only. Browsers treat http://localhost as
    # secure, so this works locally; set it to false only for a site served over
    # plain HTTP, where a Secure cookie is never sent back.
    session_cookie_secure: bool = True

    # The password app/seed.py gives the synthetic users it creates. Only the seed
    # reads it, and it refuses to run without one, so no password lives in the code.
    seed_password: str | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
