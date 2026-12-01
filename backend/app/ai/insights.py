from collections import Counter
import json
import uuid

from fastapi import HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.client import ConfigurableLLMClient
from app.models.response import SurveyResponse
from app.models.survey import Question, Survey, SurveyVersion


class SurveyInsightsResponse(BaseModel):
    survey_title: str
    total_analyzed_responses: int
    executive_summary: str
    common_themes: list[str] = Field(default_factory=list)
    major_concerns: list[str] = Field(default_factory=list)
    recommended_follow_ups: list[str] = Field(default_factory=list)


async def generate_grounded_survey_insights(
    db: AsyncSession, *, survey_id: uuid.UUID, llm: ConfigurableLLMClient | None = None
) -> SurveyInsightsResponse:
    survey = await db.scalar(
        select(Survey).where(Survey.id == survey_id, Survey.deleted_at.is_(None))
    )
    if survey is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Survey not found")

    version_ids = list(
        (await db.scalars(select(SurveyVersion.id).where(SurveyVersion.survey_id == survey.id))).all()
    )
    responses = (
        list(
            (
                await db.scalars(
                    select(SurveyResponse).where(
                        SurveyResponse.survey_version_id.in_(version_ids),
                        SurveyResponse.status != "draft",
                    )
                )
            ).all()
        )
        if version_ids
        else []
    )
    if not responses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot generate survey insights until at least one response is submitted.",
        )

    questions = list(
        (
            await db.scalars(
                select(Question).where(Question.version_id.in_(version_ids))
            )
        ).all()
    )
    q_map = {q.id: q.text for q in questions}

    status_counts = Counter(r.status for r in responses)
    risk_counts = Counter(r.risk_level or "unscored" for r in responses)
    answer_samples: dict[str, list[str]] = {}
    numeric_aggs: dict[str, list[float]] = {}

    for r in responses[:200]:
        for ans in r.answers:
            q_label = q_map.get(ans.question_id, "Question")[:80]
            if ans.answer_numeric is not None:
                numeric_aggs.setdefault(q_label, []).append(ans.answer_numeric)
            elif ans.answer_text:
                answer_samples.setdefault(q_label, []).append(ans.answer_text[:120])

    grounded_stats = {
        "survey_title": survey.title,
        "total_analyzed_responses": len(responses),
        "status_breakdown": dict(status_counts),
        "risk_breakdown": dict(risk_counts),
        "numeric_averages": {
            k: round(sum(v) / len(v), 2) for k, v in numeric_aggs.items() if v
        },
        "text_distribution_samples": {
            k: dict(Counter(v).most_common(5)) for k, v in answer_samples.items()
        },
    }

    client = llm or ConfigurableLLMClient()
    system_prompt = (
        "You are a factual survey data analyst. Summarize ONLY the provided PostgreSQL statistics. "
        "Do NOT invent counts or findings outside the input JSON. Return ONLY JSON matching: "
        '{"survey_title": str, "total_analyzed_responses": int, "executive_summary": str, '
        '"common_themes": [str], "major_concerns": [str], "recommended_follow_ups": [str]}.'
    )
    return await client.generate_structured(
        system_prompt=system_prompt,
        user_prompt=json.dumps(grounded_stats, ensure_ascii=False),
        response_model=SurveyInsightsResponse,
    )
