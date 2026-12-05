from contextlib import asynccontextmanager
import asyncio
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.v1 import api_router
from app.api.v1.tracking import ws_router as tracking_ws_router
from app.core.config import get_settings
from app.core.database import engine
from app.services.email_outbox_service import run_email_outbox_worker

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    worker = asyncio.create_task(run_email_outbox_worker())
    try:
        yield
    finally:
        worker.cancel()
        try:
            await worker
        except asyncio.CancelledError:
            pass
        await engine.dispose()


_is_prod_locked = settings.APP_ENV.strip().lower() == "production" and not settings.DEBUG

app = FastAPI(
    title=settings.APP_NAME,
    description="Intelligent Survey Management and Field Workforce Tracking System",
    version="0.1.0",
    docs_url=None if _is_prod_locked else "/docs",
    redoc_url=None if _is_prod_locked else "/redoc",
    openapi_url=None if _is_prod_locked else "/openapi.json",
    lifespan=lifespan,
)

@app.middleware("http")
async def catch_unhandled_exceptions(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception as exc:
        logger.exception(
            "Unhandled server error on %s %s: %s",
            request.method,
            request.url.path,
            type(exc).__name__,
        )
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error"},
        )


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.API_V1_PREFIX)
app.include_router(tracking_ws_router)


@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": settings.APP_NAME}


@app.get(f"{settings.API_V1_PREFIX}/health/db", tags=["Health"])
async def db_health_check() -> dict[str, str]:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return {"status": "connected", "database": "postgresql"}
    except Exception as exc:
        logger.warning("Database health check failed: %s", type(exc).__name__)
        return {"status": "disconnected", "database": "postgresql"}
