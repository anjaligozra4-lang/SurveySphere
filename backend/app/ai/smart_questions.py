import json

from app.ai.client import ConfigurableLLMClient
from app.schemas.ai import (
    AIFormAssistantRequest,
    AIFormAssistantResponse,
    AIGenerateQuestionsRequest,
    AIGenerateQuestionsResponse,
    AIImproveQuestionsRequest,
    AIImproveQuestionsResponse,
    AITranslateRequest,
    AITranslateResponse,
)
from app.schemas.surveys import QUESTION_TYPES

ALLOWED_TYPES_CSV = ", ".join(QUESTION_TYPES)


async def generate_smart_questions(
    payload: AIGenerateQuestionsRequest, llm: ConfigurableLLMClient | None = None
) -> AIGenerateQuestionsResponse:
    client = llm or ConfigurableLLMClient()
    system_prompt = (
        "You are SurveySphere Smart Questions designer. Return ONLY valid JSON matching: "
        '{"suggestions": [{"text": str, "question_type": one of ['
        + ALLOWED_TYPES_CSV
        + '], "options": [str], "is_required": bool, "help_text": str|null, '
        '"validation_rules": object|null, "section": str|null, "rationale": str|null}]}. '
        "Never include markdown outside JSON."
    )
    user_prompt = json.dumps(payload.model_dump(), ensure_ascii=False)
    return await client.generate_structured(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIGenerateQuestionsResponse,
    )


async def improve_questions(
    payload: AIImproveQuestionsRequest, llm: ConfigurableLLMClient | None = None
) -> AIImproveQuestionsResponse:
    client = llm or ConfigurableLLMClient()
    system_prompt = (
        "You are a survey methodology expert. Analyze the input questions for the requested goal "
        "and return ONLY JSON matching: "
        '{"goal": str, "findings": [{"original_id": str|null, "original_text": str|null, '
        '"suggested_text": str, "recommended_type": one of ['
        + ALLOWED_TYPES_CSV
        + '], "suggested_options": [str], "issue_detected": str|null, "explanation": str}]}.'
    )
    user_prompt = json.dumps(payload.model_dump(), ensure_ascii=False)
    return await client.generate_structured(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIImproveQuestionsResponse,
    )


async def translate_questions(
    payload: AITranslateRequest, llm: ConfigurableLLMClient | None = None
) -> AITranslateResponse:
    client = llm or ConfigurableLLMClient()
    system_prompt = (
        "Translate survey questions and options accurately between English, Hindi, and Punjabi "
        "preserving meaning and survey neutrality. Return ONLY JSON matching: "
        '{"target_language": str, "translations": [{"original_id": str|null, '
        '"translated_text": str, "translated_options": [str], "question_type": one of ['
        + ALLOWED_TYPES_CSV
        + "]}]}."
    )
    user_prompt = json.dumps(payload.model_dump(), ensure_ascii=False)
    return await client.generate_structured(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AITranslateResponse,
    )


async def run_form_assistant(
    payload: AIFormAssistantRequest, llm: ConfigurableLLMClient | None = None
) -> AIFormAssistantResponse:
    client = llm or ConfigurableLLMClient()
    system_prompt = (
        "You are SurveySphere AI Form Assistant. Fulfill the user's natural language survey instruction "
        "using the current questions context. Return ONLY JSON matching: "
        '{"summary": str, "suggested_questions": [{"text": str, "question_type": one of ['
        + ALLOWED_TYPES_CSV
        + '], "options": [str], "is_required": bool, "help_text": str|null, '
        '"validation_rules": object|null, "section": str|null, "rationale": str|null}], '
        '"warnings": [str]}.'
    )
    user_prompt = json.dumps(payload.model_dump(), ensure_ascii=False)
    return await client.generate_structured(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIFormAssistantResponse,
    )
