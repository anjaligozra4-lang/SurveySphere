import csv
from datetime import datetime
import io
import uuid

import openpyxl
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.permissions import ROLE_SUPERVISOR
from app.models.response import SurveyResponse
from app.models.survey import Survey, SurveyAssignment, SurveyVersion
from app.models.task import Task
from app.models.team import Team
from app.models.user import User


async def fetch_filtered_responses_for_export(
    db: AsyncSession,
    *,
    actor: User,
    survey_id: uuid.UUID | None = None,
    team_id: uuid.UUID | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> list[dict]:
    stmt = (
        select(SurveyResponse)
        .options(
            selectinload(SurveyResponse.task),
            selectinload(SurveyResponse.worker),
            selectinload(SurveyResponse.answers),
        )
        .where(SurveyResponse.status != "draft")
    )
    if start_date:
        stmt = stmt.where(SurveyResponse.submitted_at >= start_date)
    if end_date:
        stmt = stmt.where(SurveyResponse.submitted_at <= end_date)

    rows = list((await db.scalars(stmt.order_by(SurveyResponse.submitted_at.desc()))).all())

    allowed_task_ids: set[uuid.UUID] | None = None
    if actor.role and actor.role.name == ROLE_SUPERVISOR:
        sup_teams = list(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == actor.id))).all()
        )
        sup_surveys = list(
            (
                await db.scalars(
                    select(SurveyAssignment.survey_id).where(
                        SurveyAssignment.supervisor_id == actor.id
                    )
                )
            ).all()
        )
        t_stmt = select(Task.id).where(
            (Task.team_id.in_(sup_teams) if sup_teams else False)
            | (Task.survey_id.in_(sup_surveys) if sup_surveys else False)
            | (Task.assigned_by_id == actor.id)
        )
        allowed_task_ids = set((await db.scalars(t_stmt)).all())

    version_ids_for_survey: set[uuid.UUID] | None = None
    if survey_id:
        version_ids_for_survey = set(
            (
                await db.scalars(
                    select(SurveyVersion.id).where(SurveyVersion.survey_id == survey_id)
                )
            ).all()
        )

    task_ids_for_team: set[uuid.UUID] | None = None
    if team_id:
        task_ids_for_team = set(
            (await db.scalars(select(Task.id).where(Task.team_id == team_id))).all()
        )

    records: list[dict] = []
    for r in rows:
        if allowed_task_ids is not None and r.task_id not in allowed_task_ids:
            continue
        if version_ids_for_survey is not None and r.survey_version_id not in version_ids_for_survey:
            continue
        if task_ids_for_team is not None and r.task_id not in task_ids_for_team:
            continue

        records.append(
            {
                "response_id": str(r.id),
                "task_title": r.task.title if r.task else "",
                "worker_name": r.worker.full_name if r.worker else "",
                "status": r.status,
                "quality_score": r.quality_score if r.quality_score is not None else "",
                "risk_level": r.risk_level or "",
                "duration_seconds": r.duration_seconds if r.duration_seconds is not None else "",
                "submitted_at": r.submitted_at.isoformat() if r.submitted_at else "",
                "gps_latitude": r.gps_latitude if r.gps_latitude is not None else "",
                "gps_longitude": r.gps_longitude if r.gps_longitude is not None else "",
                "answer_count": len(r.answers),
            }
        )
    return records


def build_csv_export(records: list[dict]) -> bytes:
    buf = io.StringIO()
    headers = [
        "response_id",
        "task_title",
        "worker_name",
        "status",
        "quality_score",
        "risk_level",
        "duration_seconds",
        "submitted_at",
        "gps_latitude",
        "gps_longitude",
        "answer_count",
    ]
    writer = csv.DictWriter(buf, fieldnames=headers)
    writer.writeheader()
    for rec in records:
        writer.writerow(rec)
    return buf.getvalue().encode("utf-8")


def build_xlsx_export(records: list[dict]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SurveySphere Report"
    headers = [
        "Response ID",
        "Task",
        "Field Worker",
        "Status",
        "Quality Score",
        "Risk Level",
        "Duration (s)",
        "Submitted At",
        "Latitude",
        "Longitude",
        "Answer Count",
    ]
    ws.append(headers)
    for r in records:
        ws.append(
            [
                r["response_id"],
                r["task_title"],
                r["worker_name"],
                r["status"],
                r["quality_score"],
                r["risk_level"],
                r["duration_seconds"],
                r["submitted_at"],
                r["gps_latitude"],
                r["gps_longitude"],
                r["answer_count"],
            ]
        )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_pdf_export(records: list[dict], title: str = "SurveySphere Operational Report") -> bytes:
    buf = io.BytesIO()
    pdf = canvas.Canvas(buf, pagesize=letter)
    width, height = letter
    y = height - 50

    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(40, y, title)
    y -= 20
    pdf.setFont("Helvetica", 10)
    pdf.drawString(40, y, f"Total Verified/Submitted Responses: {len(records)}")
    y -= 24

    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(40, y, "Task")
    pdf.drawString(210, y, "Worker")
    pdf.drawString(330, y, "Status")
    pdf.drawString(410, y, "Score")
    pdf.drawString(465, y, "Risk")
    y -= 14
    pdf.line(40, y + 4, width - 40, y + 4)

    pdf.setFont("Helvetica", 8)
    for r in records[:200]:
        if y < 50:
            pdf.showPage()
            y = height - 50
            pdf.setFont("Helvetica", 8)
        pdf.drawString(40, y, str(r["task_title"])[:32])
        pdf.drawString(210, y, str(r["worker_name"])[:22])
        pdf.drawString(330, y, str(r["status"])[:16])
        pdf.drawString(410, y, str(r["quality_score"]))
        pdf.drawString(465, y, str(r["risk_level"]))
        y -= 13

    pdf.save()
    return buf.getvalue()
