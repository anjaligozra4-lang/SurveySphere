import csv
import io
import re
from typing import Iterable

import fitz  # PyMuPDF
from fastapi import HTTPException, status
import openpyxl

from app.schemas.surveys import (
    BulkImportPreviewResponse,
    ImportedQuestionCandidate,
    QUESTION_TYPES,
)

MAX_IMPORT_BYTES = 5 * 1024 * 1024
ALLOWED_IMPORT_EXTENSIONS = {".csv", ".xlsx", ".docx", ".pdf"}

TYPE_ALIASES = {
    "text": "short_text",
    "short": "short_text",
    "short text": "short_text",
    "short_text": "short_text",
    "long": "long_text",
    "paragraph": "long_text",
    "long text": "long_text",
    "long_text": "long_text",
    "mcq": "multiple_choice",
    "radio": "multiple_choice",
    "multiple choice": "multiple_choice",
    "multiple_choice": "multiple_choice",
    "checkbox": "checkboxes",
    "checkboxes": "checkboxes",
    "multi select": "checkboxes",
    "dropdown": "dropdown",
    "select": "dropdown",
    "yes/no": "yes_no",
    "yes no": "yes_no",
    "boolean": "yes_no",
    "yes_no": "yes_no",
    "number": "numerical",
    "numeric": "numerical",
    "numerical": "numerical",
    "rating": "rating_scale",
    "rating scale": "rating_scale",
    "rating_scale": "rating_scale",
    "likert": "likert_scale",
    "likert scale": "likert_scale",
    "likert_scale": "likert_scale",
    "date": "date",
    "time": "time",
    "email": "email",
    "phone": "phone",
    "phone number": "phone",
    "file": "file_upload",
    "file upload": "file_upload",
    "file_upload": "file_upload",
    "image": "image_upload",
    "photo": "image_upload",
    "image upload": "image_upload",
    "image_upload": "image_upload",
    "gps": "gps_location",
    "location": "gps_location",
    "gps location": "gps_location",
    "gps_location": "gps_location",
}

CHOICE_TYPES = {"multiple_choice", "checkboxes", "dropdown", "likert_scale"}


def normalize_question_type(raw_type: str | None, options: list[str]) -> str:
    if raw_type:
        cleaned = raw_type.strip().lower()
        if cleaned in QUESTION_TYPES:
            return cleaned
        if cleaned in TYPE_ALIASES:
            return TYPE_ALIASES[cleaned]
    if options:
        lowered = [o.lower() for o in options]
        if set(lowered) == {"yes", "no"}:
            return "yes_no"
        return "multiple_choice"
    return "short_text"


def _parse_bool(val: object) -> bool:
    if isinstance(val, bool):
        return val
    return str(val or "").strip().lower() in {"1", "true", "yes", "y", "required"}


def _parse_options(raw_opts: object) -> list[str]:
    if not raw_opts:
        return []
    text = str(raw_opts).strip()
    if not text:
        return []
    sep = "|" if "|" in text else (";" if ";" in text else ",")
    return [part.strip() for part in text.split(sep) if part.strip()]


def _extract_from_tabular_rows(rows: Iterable[dict[str, object]]) -> list[dict[str, object]]:
    extracted: list[dict[str, object]] = []
    for idx, row in enumerate(rows, start=1):
        normalized = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
        q_text = str(
            normalized.get("question")
            or normalized.get("question_text")
            or normalized.get("text")
            or ""
        ).strip()
        q_type = normalized.get("type") or normalized.get("question_type")
        options = _parse_options(normalized.get("options"))
        required = _parse_bool(normalized.get("required") or normalized.get("is_required"))
        help_text = str(normalized.get("help_text") or normalized.get("help") or "").strip() or None
        section = str(normalized.get("section") or "").strip() or None
        if q_text or q_type or options:
            extracted.append(
                {
                    "row_number": idx,
                    "text": q_text,
                    "raw_type": str(q_type) if q_type else None,
                    "options": options,
                    "is_required": required,
                    "help_text": help_text,
                    "section_title": section,
                }
            )
    return extracted


def _extract_from_lines(lines: list[str]) -> list[dict[str, object]]:
    """Parse numbered/bulleted lines and inline option hints from DOCX/PDF documents."""
    extracted: list[dict[str, object]] = []
    q_pattern = re.compile(r"^(?:Q?\d+[\.\):\-]\s*|[-*•]\s*)(.+)$", re.IGNORECASE)
    opt_pattern = re.compile(r"^(?:[A-Ea-e][\.\)]\s*|\[[ xX]?\]\s*)(.+)$")

    current: dict[str, object] | None = None
    row_counter = 0

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue

        opt_match = opt_pattern.match(line)
        if opt_match and current is not None:
            opts = current["options"]
            assert isinstance(opts, list)
            opts.append(opt_match.group(1).strip())
            continue

        q_match = q_pattern.match(line)
        if q_match or line.endswith("?"):
            if current is not None:
                extracted.append(current)
            row_counter += 1
            text_body = q_match.group(1).strip() if q_match else line
            is_req = "(required)" in text_body.lower() or text_body.endswith("*")
            text_body = re.sub(r"\(required\)", "", text_body, flags=re.IGNORECASE).rstrip("* ").strip()

            type_hint = None
            type_tag = re.search(r"\[([a-zA-Z_ ]+)\]\s*$", text_body)
            if type_tag:
                type_hint = type_tag.group(1).strip()
                text_body = text_body[: type_tag.start()].strip()

            current = {
                "row_number": row_counter,
                "text": text_body,
                "raw_type": type_hint,
                "options": [],
                "is_required": is_req,
                "help_text": None,
                "section_title": None,
            }
        elif current is not None and "options:" in line.lower():
            raw_opts = line.split(":", 1)[1]
            opts = current["options"]
            assert isinstance(opts, list)
            opts.extend(_parse_options(raw_opts))

    if current is not None:
        extracted.append(current)
    return extracted


def parse_and_preview_import(
    *,
    filename: str,
    content: bytes,
    existing_question_texts: set[str],
) -> BulkImportPreviewResponse:
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty")
    if len(content) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file exceeds 5 MB limit",
        )

    lower_name = filename.lower()
    ext = ""
    for allowed in ALLOWED_IMPORT_EXTENSIONS:
        if lower_name.endswith(allowed):
            ext = allowed
            break
    if not ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Allowed formats: CSV, XLSX, DOCX, PDF",
        )

    raw_items: list[dict[str, object]] = []
    if ext == ".csv":
        decoded = content.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(decoded))
        raw_items = _extract_from_tabular_rows(reader)
    elif ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        ws = wb.active
        rows_iter = list(ws.iter_rows(values_only=True))
        if rows_iter:
            headers = [str(h or "").strip() for h in rows_iter[0]]
            dict_rows = [
                {headers[i]: row[i] if i < len(row) else None for i in range(len(headers))}
                for row in rows_iter[1:]
            ]
            raw_items = _extract_from_tabular_rows(dict_rows)
    elif ext == ".docx":
        from docx import Document

        doc = Document(io.BytesIO(content))
        lines = [p.text for p in doc.paragraphs if p.text.strip()]
        raw_items = _extract_from_lines(lines)
    elif ext == ".pdf":
        pdf_doc = fitz.open(stream=content, filetype="pdf")
        lines: list[str] = []
        for page in pdf_doc:
            lines.extend(page.get_text("text").splitlines())
        raw_items = _extract_from_lines(lines)

    seen_in_file: set[str] = set()
    candidates: list[ImportedQuestionCandidate] = []
    valid_count = 0
    duplicate_count = 0
    error_count = 0

    for item in raw_items:
        text_val = str(item["text"]).strip()
        options = list(item["options"])  # type: ignore[arg-type]
        q_type = normalize_question_type(item["raw_type"], options)  # type: ignore[arg-type]
        errors: list[str] = []

        if len(text_val) < 2:
            errors.append("Question text is missing or too short")
        if q_type in CHOICE_TYPES and len(options) < 2:
            errors.append(f"Question type '{q_type}' requires at least 2 options")

        norm_key = text_val.lower()
        is_dup = bool(norm_key and (norm_key in seen_in_file or norm_key in existing_question_texts))
        if norm_key:
            seen_in_file.add(norm_key)

        if is_dup:
            duplicate_count += 1
        if errors:
            error_count += 1
        if not errors and not is_dup:
            valid_count += 1

        candidates.append(
            ImportedQuestionCandidate(
                row_number=int(item["row_number"]),  # type: ignore[arg-type]
                text=text_val,
                question_type=q_type,  # type: ignore[arg-type]
                options=options,
                is_required=bool(item["is_required"]),
                help_text=item["help_text"],  # type: ignore[arg-type]
                section_title=item["section_title"],  # type: ignore[arg-type]
                is_duplicate=is_dup,
                validation_errors=errors,
            )
        )

    return BulkImportPreviewResponse(
        file_name=filename,
        total_extracted=len(candidates),
        valid_count=valid_count,
        duplicate_count=duplicate_count,
        error_count=error_count,
        candidates=candidates,
    )


def generate_csv_template() -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["section", "question", "question_type", "options", "required", "help_text"])
    writer.writerow(
        [
            "Demographics",
            "What is the respondent's full name?",
            "short_text",
            "",
            "true",
            "Enter legal full name",
        ]
    )
    writer.writerow(
        [
            "Household Water",
            "Primary drinking water source?",
            "multiple_choice",
            "Piped Supply|Borewell|Community Tap|Other",
            "true",
            "Select the main source used daily",
        ]
    )
    writer.writerow(
        [
            "Satisfaction",
            "Rate local water reliability (1-5)",
            "rating_scale",
            "",
            "false",
            "1 = Poor, 5 = Excellent",
        ]
    )
    return buf.getvalue().encode("utf-8")


def generate_xlsx_template() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SurveyQuestions"
    ws.append(["section", "question", "question_type", "options", "required", "help_text"])
    ws.append(
        [
            "Demographics",
            "What is the respondent's full name?",
            "short_text",
            "",
            "true",
            "Enter legal full name",
        ]
    )
    ws.append(
        [
            "Household Water",
            "Primary drinking water source?",
            "multiple_choice",
            "Piped Supply|Borewell|Community Tap|Other",
            "true",
            "Select the main source used daily",
        ]
    )
    ws.append(
        [
            "Satisfaction",
            "Rate local water reliability (1-5)",
            "rating_scale",
            "",
            "false",
            "1 = Poor, 5 = Excellent",
        ]
    )
    stream = io.BytesIO()
    wb.save(stream)
    return stream.getvalue()
