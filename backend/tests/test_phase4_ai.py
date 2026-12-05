import json
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi.testclient import TestClient
import pytest

from app.ai.client import AIServiceError, ConfigurableLLMClient
from app.ai.smart_questions import generate_smart_questions, translate_questions
from app.core.permissions import ROLE_FIELD_WORKER, get_current_user
from app.main import app
from app.schemas.ai import (
    AIGenerateQuestionsRequest,
    AIGenerateQuestionsResponse,
    AITranslateRequest,
    ExistingQuestionContext,
)


def test_ai_endpoints_return_503_when_unconfigured() -> None:
    admin = SimpleNamespace(
        id=uuid.uuid4(),
        email="admin@surveysphere.local",
        role=SimpleNamespace(name="admin"),
        is_active=True,
        can_create_survey_drafts=True,
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(app)
    try:
        status_res = client.get("/api/v1/ai/status")
        assert status_res.status_code == 200
        assert status_res.json()["configured"] is False

        gen_res = client.post(
            "/api/v1/ai/questions/generate",
            json={"topic": "Water", "objective": "Assess quality", "num_questions": 3},
        )
        assert gen_res.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_worker_blocked_from_ai_endpoints() -> None:
    worker = SimpleNamespace(
        id=uuid.uuid4(),
        email="worker@surveysphere.local",
        role=SimpleNamespace(name=ROLE_FIELD_WORKER),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: worker
    client = TestClient(app)
    try:
        assert client.get("/api/v1/ai/status").status_code == 403
        assert (
            client.post(
                "/api/v1/ai/questions/generate",
                json={"topic": "Water", "objective": "Assess quality"},
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_smart_questions_validates_structured_llm_output() -> None:
    mock_client = ConfigurableLLMClient()
    mock_client.is_configured = lambda: True  # type: ignore[method-assign]
    mock_client.ensure_configured = lambda: None  # type: ignore[method-assign]
    mock_client._call_openai_compatible = AsyncMock(  # type: ignore[method-assign]
        return_value=json.dumps(
            {
                "suggestions": [
                    {
                        "text": "How do you rate bus frequency?",
                        "question_type": "rating_scale",
                        "options": [],
                        "is_required": True,
                        "help_text": "1 = Very Poor, 5 = Excellent",
                        "validation_rules": {"min": 1, "max": 5},
                        "section": "Transit",
                        "rationale": "Measures service satisfaction",
                    }
                ]
            }
        )
    )

    result = await generate_smart_questions(
        AIGenerateQuestionsRequest(
            topic="Public Transit",
            objective="Evaluate commute reliability",
            num_questions=1,
        ),
        llm=mock_client,
    )
    assert isinstance(result, AIGenerateQuestionsResponse)
    assert len(result.suggestions) == 1
    assert result.suggestions[0].question_type == "rating_scale"


@pytest.mark.asyncio
async def test_smart_questions_rejects_invalid_json_from_llm() -> None:
    mock_client = ConfigurableLLMClient()
    mock_client.is_configured = lambda: True  # type: ignore[method-assign]
    mock_client.ensure_configured = lambda: None  # type: ignore[method-assign]
    mock_client._call_openai_compatible = AsyncMock(  # type: ignore[method-assign]
        return_value='{"suggestions": [{"question_type": "invalid_type"}]}'
    )

    with pytest.raises(AIServiceError) as exc:
        await generate_smart_questions(
            AIGenerateQuestionsRequest(topic="Water", objective="Quality"),
            llm=mock_client,
        )
    assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_translation_supports_hindi_and_punjabi() -> None:
    mock_client = ConfigurableLLMClient()
    mock_client.is_configured = lambda: True  # type: ignore[method-assign]
    mock_client.ensure_configured = lambda: None  # type: ignore[method-assign]
    mock_client._call_openai_compatible = AsyncMock(  # type: ignore[method-assign]
        return_value=json.dumps(
            {
                "target_language": "Punjabi",
                "translations": [
                    {
                        "original_id": "q1",
                        "translated_text": "ਕੀ ਤੁਹਾਡੇ ਘਰ ਵਿੱਚ ਸਾਫ਼ ਪੀਣ ਵਾਲਾ ਪਾਣੀ ਹੈ?",
                        "translated_options": ["ਹਾਂ", "ਨਹੀਂ"],
                        "question_type": "yes_no",
                    }
                ],
            }
        )
    )

    res = await translate_questions(
        AITranslateRequest(
            source_language="English",
            target_language="Punjabi",
            questions=[
                ExistingQuestionContext(
                    id="q1",
                    text="Do you have clean drinking water?",
                    question_type="yes_no",
                    options=["Yes", "No"],
                )
            ],
        ),
        llm=mock_client,
    )
    assert res.target_language == "Punjabi"
    assert len(res.translations) == 1


def test_support_chat_supports_only_en_hi_pa_and_preserves_context() -> None:
    """Support chat must respond in en/hi/pa (Gurmukhi), preserve history, and reject other languages."""
    from fastapi.testclient import TestClient
    from app.ai.support_chat import support_chat_rate_limiter
    from app.main import app

    support_chat_rate_limiter.reset("support-chat:testclient")
    client = TestClient(app)

    en_res = client.post(
        "/api/v1/ai/support-chat",
        json={"message": "How does GPS tracking consent work?", "language": "en", "history": []},
    )
    assert en_res.status_code == 200
    assert en_res.json()["language"] == "en"
    assert "consent" in en_res.json()["reply"].lower()

    hi_res = client.post(
        "/api/v1/ai/support-chat",
        json={
            "message": "कृपया इसे विस्तार से समझाएं",
            "language": "hi",
            "history": [
                {"role": "user", "content": "How does GPS tracking consent work?"},
                {"role": "assistant", "content": en_res.json()["reply"]},
            ],
        },
    )
    assert hi_res.status_code == 200
    assert hi_res.json()["language"] == "hi"
    assert "GPS" in hi_res.json()["reply"]

    pa_res = client.post(
        "/api/v1/ai/support-chat",
        json={
            "message": "ਪੰਜਾਬੀ ਵਿੱਚ ਦੱਸੋ",
            "language": "pa",
            "history": [
                {"role": "user", "content": "How does GPS tracking consent work?"},
                {"role": "assistant", "content": en_res.json()["reply"]},
            ],
        },
    )
    assert pa_res.status_code == 200
    assert pa_res.json()["language"] == "pa"
    assert "ਸਹਿਮਤੀ" in pa_res.json()["reply"]

    for bad_lang in ("es", "fr", "ur", "hinglish"):
        bad = client.post(
            "/api/v1/ai/support-chat",
            json={"message": "hello", "language": bad_lang, "history": []},
        )
        assert bad.status_code == 422
