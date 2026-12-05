import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.client import ConfigurableLLMClient
from app.ai.insights import SurveyInsightsResponse, generate_grounded_survey_insights
from app.ai.smart_questions import (
    generate_smart_questions,
    improve_questions,
    run_form_assistant,
    translate_questions,
)
from app.ai.support_chat import run_support_chat
from app.core.config import get_settings
from app.core.database import get_db
from app.core.permissions import require_supervisor_or_admin, require_survey_draft_access
from app.models.user import User
from app.schemas.ai import (
    AIFormAssistantRequest,
    AIFormAssistantResponse,
    AIGenerateQuestionsRequest,
    AIGenerateQuestionsResponse,
    AIImproveQuestionsRequest,
    AIImproveQuestionsResponse,
    AIStatusResponse,
    AITranslateRequest,
    AITranslateResponse,
    SupportChatRequest,
    SupportChatResponse,
)

router = APIRouter(prefix="/ai", tags=["AI Smart Questions"])


@router.get("/status", response_model=AIStatusResponse)
async def get_ai_status(_: User = Depends(require_supervisor_or_admin)) -> AIStatusResponse:
    settings = get_settings()
    client = ConfigurableLLMClient()
    return AIStatusResponse(
        enabled=settings.AI_ENABLED,
        configured=client.is_configured(),
        provider=settings.AI_PROVIDER,
        model=settings.AI_MODEL,
    )


@router.post("/questions/generate", response_model=AIGenerateQuestionsResponse)
async def ai_generate_questions(
    payload: AIGenerateQuestionsRequest,
    _: User = Depends(require_survey_draft_access),
) -> AIGenerateQuestionsResponse:
    return await generate_smart_questions(payload)


@router.post("/questions/improve", response_model=AIImproveQuestionsResponse)
async def ai_improve_questions(
    payload: AIImproveQuestionsRequest,
    _: User = Depends(require_survey_draft_access),
) -> AIImproveQuestionsResponse:
    return await improve_questions(payload)


@router.post("/questions/translate", response_model=AITranslateResponse)
async def ai_translate_questions(
    payload: AITranslateRequest,
    _: User = Depends(require_survey_draft_access),
) -> AITranslateResponse:
    return await translate_questions(payload)


@router.post("/assistant", response_model=AIFormAssistantResponse)
async def ai_form_assistant(
    payload: AIFormAssistantRequest,
    _: User = Depends(require_survey_draft_access),
) -> AIFormAssistantResponse:
    return await run_form_assistant(payload)


@router.post("/surveys/{survey_id}/insights", response_model=SurveyInsightsResponse)
async def ai_survey_insights(
    survey_id: uuid.UUID,
    _: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> SurveyInsightsResponse:
    return await generate_grounded_survey_insights(db, survey_id=survey_id)


@router.post("/support-chat", response_model=SupportChatResponse)
async def ai_support_chat(
    payload: SupportChatRequest,
    request: Request,
) -> SupportChatResponse:
    forwarded = request.headers.get("x-forwarded-for")
    client_ip = (
        forwarded.split(",")[0].strip()
        if forwarded
        else (request.client.host if request.client else "unknown")
    )
    return await run_support_chat(payload, rate_key=f"support-chat:{client_ip}")
