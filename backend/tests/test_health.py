from fastapi.testclient import TestClient

from app.core.config import Settings, normalize_postgres_url
from app.main import app


def test_health_endpoint() -> None:
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "SurveySphere"}


def test_render_postgres_url_normalization_and_sync_derivation() -> None:
    s1 = Settings(_env_file=None, DATABASE_URL="postgres://user:pass@dpg-123-a/surveysphere")
    assert s1.DATABASE_URL == "postgresql+asyncpg://user:pass@dpg-123-a/surveysphere"
    assert s1.SYNC_DATABASE_URL == "postgresql+psycopg://user:pass@dpg-123-a/surveysphere"

    s2 = Settings(
        _env_file=None,
        DATABASE_URL="postgresql://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?sslmode=require",
    )
    assert (
        s2.DATABASE_URL
        == "postgresql+asyncpg://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?ssl=require"
    )
    assert (
        s2.SYNC_DATABASE_URL
        == "postgresql+psycopg://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?sslmode=require"
    )

    assert (
        normalize_postgres_url("postgresql+asyncpg://u:p@host:5432/db", "psycopg")
        == "postgresql+psycopg://u:p@host:5432/db"
    )
