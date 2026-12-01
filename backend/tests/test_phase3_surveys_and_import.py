import io
import uuid
from types import SimpleNamespace

from docx import Document
import fitz
from fastapi import HTTPException
from fastapi.testclient import TestClient
import openpyxl
import pytest

from app.core.permissions import ROLE_FIELD_WORKER, ROLE_SUPERVISOR, get_current_user
from app.main import app
from app.services.import_service import (
    generate_csv_template,
    generate_xlsx_template,
    parse_and_preview_import,
)
from app.services.survey_service import _ensure_draft_editable


def test_published_version_is_immutable() -> None:
    published_version = SimpleNamespace(is_published=True)
    with pytest.raises(HTTPException) as exc:
        _ensure_draft_editable(published_version)  # type: ignore[arg-type]
    assert exc.value.status_code == 409


def test_csv_import_detects_duplicates_and_invalid_choices() -> None:
    csv_bytes = (
        "section,question,question_type,options,required,help_text\n"
        "General,What is your age?,numerical,,true,Years\n"
        "General,What is your age?,numerical,,true,Duplicate inside file\n"
        "General,Pick one option,multiple_choice,OnlyOne,false,\n"
        "General,Existing Question?,short_text,,false,\n"
    ).encode("utf-8")

    preview = parse_and_preview_import(
        filename="questions.csv",
        content=csv_bytes,
        existing_question_texts={"existing question?"},
    )
    assert preview.total_extracted == 4
    assert preview.valid_count == 1
    assert preview.duplicate_count == 2
    assert preview.error_count == 1
    assert preview.candidates[2].validation_errors


def test_xlsx_import_and_template_roundtrip() -> None:
    xlsx_bytes = generate_xlsx_template()
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
    assert wb.active.title == "SurveyQuestions"

    preview = parse_and_preview_import(
        filename="template.xlsx",
        content=xlsx_bytes,
        existing_question_texts=set(),
    )
    assert preview.total_extracted == 3
    assert preview.valid_count == 3
    assert preview.error_count == 0


def test_csv_template_generation() -> None:
    csv_bytes = generate_csv_template()
    preview = parse_and_preview_import(
        filename="template.csv",
        content=csv_bytes,
        existing_question_texts=set(),
    )
    assert preview.total_extracted == 3
    assert preview.valid_count == 3


def test_docx_and_pdf_question_extraction() -> None:
    # DOCX extraction
    doc = Document()
    doc.add_paragraph("1. How reliable is water supply? [multiple_choice] (required)")
    doc.add_paragraph("A. Daily")
    doc.add_paragraph("B. Weekly")
    docx_buf = io.BytesIO()
    doc.save(docx_buf)

    docx_preview = parse_and_preview_import(
        filename="survey.docx",
        content=docx_buf.getvalue(),
        existing_question_texts=set(),
    )
    assert docx_preview.total_extracted == 1
    assert docx_preview.candidates[0].question_type == "multiple_choice"
    assert docx_preview.candidates[0].is_required is True
    assert docx_preview.candidates[0].options == ["Daily", "Weekly"]

    # PDF extraction
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((72, 72), "1. Do you have electricity? [yes_no]\nA. Yes\nB. No")
    pdf_bytes = pdf.tobytes()

    pdf_preview = parse_and_preview_import(
        filename="survey.pdf",
        content=pdf_bytes,
        existing_question_texts=set(),
    )
    assert pdf_preview.total_extracted == 1
    assert pdf_preview.candidates[0].question_type == "yes_no"


def test_worker_and_unpermitted_supervisor_blocked_from_studio() -> None:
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
        assert client.get("/api/v1/surveys").status_code == 403
        assert client.post("/api/v1/surveys", json={"title": "Test"}).status_code == 403
    finally:
        app.dependency_overrides.clear()

    sup_no_draft = SimpleNamespace(
        id=uuid.uuid4(),
        email="sup@surveysphere.local",
        role=SimpleNamespace(name=ROLE_SUPERVISOR),
        is_active=True,
        can_create_survey_drafts=False,
    )
    app.dependency_overrides[get_current_user] = lambda: sup_no_draft
    try:
        assert client.post("/api/v1/surveys", json={"title": "Test"}).status_code == 403
    finally:
        app.dependency_overrides.clear()
