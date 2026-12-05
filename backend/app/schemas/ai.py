from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.surveys import QuestionTypeLiteral


class AIStatusResponse(BaseModel):
    enabled: bool
    configured: bool
    provider: str
    model: str


class SuggestedQuestion(BaseModel):
    text: str = Field(min_length=2, max_length=2000)
    question_type: QuestionTypeLiteral
    options: list[str] = Field(default_factory=list)
    is_required: bool = False
    help_text: str | None = None
    validation_rules: dict[str, Any] | None = None
    section: str | None = None
    rationale: str | None = None


class AIGenerateQuestionsRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=300)
    objective: str = Field(min_length=2, max_length=1000)
    target_audience: str = Field(default="General respondents", max_length=255)
    num_questions: int = Field(default=5, ge=1, le=20)
    preferred_types: list[QuestionTypeLiteral] = Field(default_factory=list)
    language: Literal["English", "Hindi", "Punjabi"] = "English"
    additional_instructions: str | None = Field(default=None, max_length=1000)


class AIGenerateQuestionsResponse(BaseModel):
    suggestions: list[SuggestedQuestion]


class ExistingQuestionContext(BaseModel):
    id: str | None = None
    text: str
    question_type: QuestionTypeLiteral
    options: list[str] = Field(default_factory=list)


class AIImproveQuestionsRequest(BaseModel):
    questions: list[ExistingQuestionContext] = Field(min_length=1, max_length=50)
    goal: Literal[
        "improve_clarity",
        "simplify_wording",
        "detect_ambiguous",
        "detect_bias",
        "detect_repetitive",
        "recommend_missing",
        "suggest_options",
        "recommend_type",
    ] = "improve_clarity"


class ImprovedQuestionSuggestion(BaseModel):
    original_id: str | None = None
    original_text: str | None = None
    suggested_text: str
    recommended_type: QuestionTypeLiteral
    suggested_options: list[str] = Field(default_factory=list)
    issue_detected: str | None = None
    explanation: str


class AIImproveQuestionsResponse(BaseModel):
    goal: str
    findings: list[ImprovedQuestionSuggestion]


class AITranslateRequest(BaseModel):
    source_language: Literal["English", "Hindi", "Punjabi"] = "English"
    target_language: Literal["English", "Hindi", "Punjabi"]
    questions: list[ExistingQuestionContext] = Field(min_length=1, max_length=50)


class TranslatedQuestionItem(BaseModel):
    original_id: str | None = None
    translated_text: str
    translated_options: list[str] = Field(default_factory=list)
    question_type: QuestionTypeLiteral


class AITranslateResponse(BaseModel):
    target_language: str
    translations: list[TranslatedQuestionItem]


class AIFormAssistantRequest(BaseModel):
    instruction: str = Field(min_length=3, max_length=1500)
    current_questions: list[ExistingQuestionContext] = Field(default_factory=list)


class AIFormAssistantResponse(BaseModel):
    summary: str
    suggested_questions: list[SuggestedQuestion] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


SupportedLanguage = Literal["en", "hi", "pa"]


class SupportChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class SupportChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1500)
    language: SupportedLanguage = "en"
    history: list[SupportChatMessage] = Field(default_factory=list, max_length=20)


class SupportChatResponse(BaseModel):
    reply: str
    language: SupportedLanguage
    source: Literal["llm", "knowledge_base"]
