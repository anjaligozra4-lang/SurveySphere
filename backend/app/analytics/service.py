from collections import defaultdict
from datetime import datetime, timezone
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.models.rbac import Role
from app.models.response import SurveyResponse
from app.models.survey import Survey, SurveyAssignment, SurveyVersion
from app.models.task import Task
from app.models.team import Team, TeamMember
from app.models.user import User


async def compute_admin_analytics(db: AsyncSession) -> dict:
    total_surveys = int(
        (await db.scalar(select(func.count(Survey.id)).where(Survey.deleted_at.is_(None)))) or 0
    )
    active_surveys = int(
        (
            await db.scalar(
                select(func.count(Survey.id)).where(
                    Survey.deleted_at.is_(None), Survey.status == "published"
                )
            )
        )
        or 0
    )
    sup_role = await db.scalar(select(Role).where(Role.name == ROLE_SUPERVISOR))
    wrk_role = await db.scalar(select(Role).where(Role.name == ROLE_FIELD_WORKER))

    total_supervisors = (
        int(
            (
                await db.scalar(
                    select(func.count(User.id)).where(
                        User.role_id == sup_role.id, User.deleted_at.is_(None)
                    )
                )
            )
            or 0
        )
        if sup_role
        else 0
    )
    total_workers = (
        int(
            (
                await db.scalar(
                    select(func.count(User.id)).where(
                        User.role_id == wrk_role.id, User.deleted_at.is_(None)
                    )
                )
            )
            or 0
        )
        if wrk_role
        else 0
    )

    responses = list(
        (
            await db.scalars(
                select(SurveyResponse).where(SurveyResponse.status != "draft")
            )
        ).all()
    )
    total_responses = len(responses)

    # Trend by submission date
    trend_map: dict[str, int] = defaultdict(int)
    flagged_stats = {"low": 0, "medium": 0, "high": 0}
    geo_points = []
    for r in responses:
        dt = r.submitted_at or r.created_at
        trend_map[dt.strftime("%Y-%m-%d")] += 1
        if r.risk_level in flagged_stats:
            flagged_stats[r.risk_level] += 1
        if r.gps_latitude is not None and r.gps_longitude is not None:
            geo_points.append({"lat": r.gps_latitude, "lng": r.gps_longitude, "status": r.status})

    trends = [{"date": d, "count": c} for d, c in sorted(trend_map.items())]

    # Survey completion rates
    surveys = list((await db.scalars(select(Survey).where(Survey.deleted_at.is_(None)))).all())
    survey_ids = [s.id for s in surveys]
    versions_by_survey: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    if survey_ids:
        version_rows = (
            await db.execute(
                select(SurveyVersion.id, SurveyVersion.survey_id).where(
                    SurveyVersion.survey_id.in_(survey_ids)
                )
            )
        ).all()
        for ver_id, srv_id in version_rows:
            versions_by_survey[srv_id].add(ver_id)

    survey_rates = []
    for s in surveys:
        ver_ids = versions_by_survey.get(s.id, set())
        cnt = sum(1 for r in responses if r.survey_version_id in ver_ids)
        target = s.response_target or 0
        pct = round(min(100.0, (cnt / target) * 100.0), 1) if target > 0 else None
        survey_rates.append(
            {
                "survey_id": str(s.id),
                "title": s.title,
                "responses": cnt,
                "target": target,
                "completion_rate": pct,
            }
        )

    # Team performance
    teams = list((await db.scalars(select(Team))).all())
    team_perf = []
    for t in teams:
        t_tasks = list((await db.scalars(select(Task).where(Task.team_id == t.id))).all())
        completed_t = sum(1 for tk in t_tasks if tk.status == "completed")
        team_perf.append(
            {
                "team_name": t.name,
                "total_tasks": len(t_tasks),
                "completed_tasks": completed_t,
            }
        )

    return {
        "total_surveys": total_surveys,
        "active_surveys": active_surveys,
        "total_supervisors": total_supervisors,
        "total_field_workers": total_workers,
        "total_responses": total_responses,
        "survey_completion_rates": survey_rates,
        "response_trends": trends,
        "geographic_distribution": geo_points[:200],
        "team_performance": team_perf,
        "flagged_response_statistics": flagged_stats,
    }


async def compute_supervisor_analytics(db: AsyncSession, supervisor_id: uuid.UUID) -> dict:
    team_ids = list(
        (await db.scalars(select(Team.id).where(Team.supervisor_id == supervisor_id))).all()
    )
    direct_survey_ids = set(
        (
            await db.scalars(
                select(SurveyAssignment.survey_id).where(
                    SurveyAssignment.supervisor_id == supervisor_id
                )
            )
        ).all()
    )
    created_survey_ids = set(
        (
            await db.scalars(
                select(Survey.id).where(
                    Survey.created_by == supervisor_id,
                    Survey.deleted_at.is_(None),
                )
            )
        ).all()
    )
    worker_ids = set(
        (
            await db.scalars(
                select(TeamMember.user_id).where(
                    TeamMember.team_id.in_(team_ids), TeamMember.is_active.is_(True)
                )
            )
        ).all()
        if team_ids
        else []
    )
    tasks = list(
        (
            await db.scalars(
                select(Task).where(
                    (Task.team_id.in_(team_ids) if team_ids else False)
                    | (Task.assigned_by_id == supervisor_id)
                )
            )
        ).all()
    )
    authorized_survey_ids = direct_survey_ids | created_survey_ids | {t.survey_id for t in tasks}
    assigned_surveys = (
        int(
            (
                await db.scalar(
                    select(func.count(Survey.id)).where(
                        Survey.id.in_(authorized_survey_ids),
                        Survey.deleted_at.is_(None),
                    )
                )
            )
            or 0
        )
        if authorized_survey_ids
        else 0
    )
    now = datetime.now(timezone.utc)
    completed_tasks = sum(1 for t in tasks if t.status == "completed")
    pending_tasks = sum(
        1 for t in tasks if t.status in {"pending", "assigned", "accepted", "in_progress"}
    )
    overdue_tasks = sum(
        1
        for t in tasks
        if t.deadline and t.deadline < now and t.status not in {"completed", "cancelled", "submitted"}
    )

    task_ids = [t.id for t in tasks]
    responses = (
        list(
            (
                await db.scalars(
                    select(SurveyResponse).where(
                        SurveyResponse.task_id.in_(task_ids), SurveyResponse.status != "draft"
                    )
                )
            ).all()
        )
        if task_ids
        else []
    )
    approved = sum(1 for r in responses if r.status == "approved")
    approval_rate = round((approved / len(responses)) * 100.0, 1) if responses else 0.0
    scores = [r.quality_score for r in responses if r.quality_score is not None]
    avg_quality = round(sum(scores) / len(scores), 1) if scores else 0.0

    return {
        "assigned_workers": len(worker_ids),
        "assigned_surveys": assigned_surveys,
        "completed_tasks": completed_tasks,
        "pending_tasks": pending_tasks,
        "overdue_tasks": overdue_tasks,
        "total_responses": len(responses),
        "approval_rate": approval_rate,
        "average_quality_score": avg_quality,
    }


async def compute_worker_analytics(db: AsyncSession, worker_id: uuid.UUID) -> dict:
    tasks = list((await db.scalars(select(Task).where(Task.assigned_to_id == worker_id))).all())
    completed = sum(1 for t in tasks if t.status == "completed")
    pending = sum(1 for t in tasks if t.status in {"assigned", "accepted", "in_progress"})
    responses = list(
        (
            await db.scalars(
                select(SurveyResponse).where(
                    SurveyResponse.worker_id == worker_id, SurveyResponse.status != "draft"
                )
            )
        ).all()
    )
    approved = sum(1 for r in responses if r.status == "approved")
    corrections = sum(1 for r in responses if r.status == "correction_requested")
    completion_rate = round((completed / len(tasks)) * 100.0, 1) if tasks else 0.0

    return {
        "assigned_tasks": len(tasks),
        "completed_tasks": completed,
        "pending_tasks": pending,
        "submitted_responses": len(responses),
        "approved_responses": approved,
        "correction_requests": corrections,
        "personal_completion_rate": completion_rate,
    }
