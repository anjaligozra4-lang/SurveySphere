from datetime import datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, Field

QUESTION_TYPES = (
    "short_text",
    "long_text",
    "multiple_choice",
    "checkboxes",
    "dropdown",
    "yes_no",
    "numerical",
    "rating_scale",
    "likert_scale",
    "date",
    "time",
    "email",
    "phone",
    "file_upload",
    "image_upload",
    "gps_location",
)

QuestionTypeLiteral = Literal[
    "short_text",
    "long_text",
    "multiple_choice",
    "checkboxes",
    "dropdown",
    "yes_no",
    "numerical",
    "rating_scale",
    "likert_scale",
    "date",
    "time",
    "email",
    "phone",
    "file_upload",
    "image_upload",
    "gps_location",
]

ConditionOperatorLiteral = Literal["equals", "not_equals", "contains", "gt", "lt", "in"]
ConditionActionLiteral = Literal["show", "hide", "skip_to"]


class CategoryCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class CategoryResponse(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    is_active: bool


class SurveyLocationInput(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    area_name: str | None = Field(default=None, max_length=200)
    state: str = Field(default="Punjab", min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=120)
    constituency: str | None = Field(default=None, max_length=150)
    village: str | None = Field(default=None, max_length=150)
    ward: str | None = Field(default=None, max_length=100)
    address: str | None = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_meters: int = Field(default=500, ge=50, le=100000)
    assigned_team_id: uuid.UUID | None = None
    assigned_worker_id: uuid.UUID | None = None


class SurveyLocationResponse(SurveyLocationInput):
    id: uuid.UUID
    is_active: bool = True


class QuestionOptionInput(BaseModel):
    label: str = Field(min_length=1, max_length=255)
    value: str = Field(min_length=1, max_length=255)
    order_index: int = 0


class QuestionOptionResponse(QuestionOptionInput):
    id: uuid.UUID


class QuestionConditionInput(BaseModel):
    source_question_id: uuid.UUID
    operator: ConditionOperatorLiteral
    expected_value_json: Any
    action: ConditionActionLiteral = "show"


class QuestionConditionResponse(QuestionConditionInput):
    id: uuid.UUID


class QuestionInput(BaseModel):
    section_id: uuid.UUID | None = None
    question_type: QuestionTypeLiteral
    text: str = Field(min_length=2, max_length=2000)
    help_text: str | None = Field(default=None, max_length=1000)
    is_required: bool = False
    validation_rules_json: dict[str, Any] | None = None
    order_index: int = 0
    options: list[QuestionOptionInput] = Field(default_factory=list)
    conditions: list[QuestionConditionInput] = Field(default_factory=list)


class QuestionResponse(BaseModel):
    id: uuid.UUID
    version_id: uuid.UUID
    section_id: uuid.UUID | None
    question_type: QuestionTypeLiteral
    text: str
    help_text: str | None
    is_required: bool
    validation_rules_json: dict[str, Any] | None
    order_index: int
    options: list[QuestionOptionResponse]
    conditions: list[QuestionConditionResponse]


class SectionInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    order_index: int = 0


class SectionResponse(SectionInput):
    id: uuid.UUID
    version_id: uuid.UUID


class ReorderQuestionsRequest(BaseModel):
    question_ids: list[uuid.UUID]


class SurveyVersionSummary(BaseModel):
    id: uuid.UUID
    survey_id: uuid.UUID
    version_number: int
    is_published: bool
    published_at: datetime | None
    created_at: datetime


class SurveyVersionDetail(SurveyVersionSummary):
    sections: list[SectionResponse]
    questions: list[QuestionResponse]


class SurveyCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    description: str | None = None
    category_id: uuid.UUID | None = None
    parent_survey_id: uuid.UUID | None = None
    target_audience: str | None = Field(default=None, max_length=255)
    objective: str | None = None
    instructions: str | None = None
    start_date: datetime | None = None
    end_date: datetime | None = None
    response_target: int | None = Field(default=None, ge=1)
    assigned_supervisor_ids: list[uuid.UUID] = Field(default_factory=list)
    locations: list[SurveyLocationInput] = Field(default_factory=list)


class SurveyUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=255)
    description: str | None = None
    category_id: uuid.UUID | None = None
    parent_survey_id: uuid.UUID | None = None
    target_audience: str | None = Field(default=None, max_length=255)
    objective: str | None = None
    instructions: str | None = None
    start_date: datetime | None = None
    end_date: datetime | None = None
    response_target: int | None = Field(default=None, ge=1)
    locations: list[SurveyLocationInput] | None = None


class AssignSupervisorRequest(BaseModel):
    supervisor_ids: list[uuid.UUID]


class SurveySummary(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    category_id: uuid.UUID | None
    category_name: str | None
    parent_survey_id: uuid.UUID | None = None
    parent_survey_title: str | None = None
    target_audience: str | None
    objective: str | None
    instructions: str | None
    status: str
    start_date: datetime | None
    end_date: datetime | None
    response_target: int | None
    latest_version_number: int
    published_version_id: uuid.UUID | None
    draft_version_id: uuid.UUID | None
    assigned_supervisors: list[dict[str, str]]
    locations: list[SurveyLocationResponse]
    created_at: datetime
    updated_at: datetime


class SurveyDetailResponse(SurveySummary):
    versions: list[SurveyVersionDetail]


class QuestionTemplateCreate(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    category: str | None = None
    question_type: QuestionTypeLiteral
    template_json: dict[str, Any]
    is_shared: bool = True


class QuestionTemplateResponse(QuestionTemplateCreate):
    id: uuid.UUID
    created_at: datetime


class ImportedQuestionCandidate(BaseModel):
    row_number: int
    text: str
    question_type: QuestionTypeLiteral
    options: list[str] = Field(default_factory=list)
    is_required: bool = False
    help_text: str | None = None
    section_title: str | None = None
    is_duplicate: bool = False
    validation_errors: list[str] = Field(default_factory=list)


class BulkImportPreviewResponse(BaseModel):
    file_name: str
    total_extracted: int
    valid_count: int
    duplicate_count: int
    error_count: int
    candidates: list[ImportedQuestionCandidate]


class BulkImportConfirmRequest(BaseModel):
    questions: list[ImportedQuestionCandidate]
