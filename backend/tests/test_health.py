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
        DATABASE_URL="postgresql://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?sslmode=require&channel_binding=require",
    )
    assert (
        s2.DATABASE_URL
        == "postgresql+asyncpg://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?ssl=require"
    )
    assert (
        s2.SYNC_DATABASE_URL
        == "postgresql+psycopg://user:pass@dpg-123-a.singapore-postgres.render.com/surveysphere?sslmode=require&channel_binding=require"
    )

    assert (
        normalize_postgres_url("postgresql+asyncpg://u:p@host:5432/db", "psycopg")
        == "postgresql+psycopg://u:p@host:5432/db"
    )
    assert (
        normalize_postgres_url(
            "postgresql://u:p@ep-pooler.neon.tech/neondb??sslmode=require&channel_binding=require",
            "asyncpg",
        )
        == "postgresql+asyncpg://u:p@ep-pooler.neon.tech/neondb?ssl=require"
    )


def test_unhandled_500_preserves_cors_headers() -> None:
    def boom() -> None:
        raise RuntimeError("simulated db outage")

    app.add_api_route("/_test-boom", boom, methods=["GET"])
    try:
        client = TestClient(app, raise_server_exceptions=False)
        res = client.get("/_test-boom", headers={"Origin": "http://localhost:5173"})
        assert res.status_code == 500
        assert res.json() == {"detail": "Internal server error"}
        assert res.headers.get("access-control-allow-origin") == "http://localhost:5173"
    finally:
        app.router.routes = [r for r in app.router.routes if getattr(r, "path", None) != "/_test-boom"]
