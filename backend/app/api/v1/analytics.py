from datetime import datetime
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.analytics import export_service, service as analytics_service
from app.core.database import get_db
from app.core.permissions import (
    require_admin,
    require_field_worker,
    require_supervisor_or_admin,
)
from app.models.user import User

router = APIRouter(tags=["Analytics & Reports"])


@router.get("/analytics/admin")
async def get_admin_analytics(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await analytics_service.compute_admin_analytics(db)


@router.get("/analytics/supervisor")
async def get_supervisor_analytics(
    supervisor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await analytics_service.compute_supervisor_analytics(db, supervisor.id)


@router.get("/analytics/worker")
async def get_worker_analytics(
    worker: User = Depends(require_field_worker),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await analytics_service.compute_worker_analytics(db, worker.id)


@router.get("/reports/export")
async def export_report(
    fmt: str = Query(default="csv", alias="format"),
    survey_id: uuid.UUID | None = Query(default=None),
    team_id: uuid.UUID | None = Query(default=None),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    actor: User = Depends(require_supervisor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> Response:
    records = await export_service.fetch_filtered_responses_for_export(
        db,
        actor=actor,
        survey_id=survey_id,
        team_id=team_id,
        start_date=start_date,
        end_date=end_date,
    )
    fmt_clean = fmt.strip().lower()
    if fmt_clean == "csv":
        return Response(
            content=export_service.build_csv_export(records),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="surveysphere_report.csv"'},
        )
    if fmt_clean in {"xlsx", "excel"}:
        return Response(
            content=export_service.build_xlsx_export(records),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="surveysphere_report.xlsx"'},
        )
    if fmt_clean == "pdf":
        return Response(
            content=export_service.build_pdf_export(records),
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="surveysphere_report.pdf"'},
        )
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Supported export formats: csv, xlsx, pdf",
    )
