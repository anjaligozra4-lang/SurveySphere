from fastapi import APIRouter

from app.api.v1.admin import router as admin_router
from app.api.v1.ai import router as ai_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.responses import router as responses_router
from app.api.v1.surveys import router as surveys_router
from app.api.v1.tasks import router as tasks_router
from app.api.v1.teams import router as teams_router
from app.api.v1.tracking import router as tracking_router
from app.api.v1.users import router as users_router

api_router = APIRouter()
api_router.include_router(auth_router)
api_router.include_router(users_router)
api_router.include_router(teams_router)
api_router.include_router(surveys_router)
api_router.include_router(tasks_router)
api_router.include_router(responses_router)
api_router.include_router(tracking_router)
api_router.include_router(ai_router)
api_router.include_router(analytics_router)
api_router.include_router(notifications_router)
api_router.include_router(admin_router)
