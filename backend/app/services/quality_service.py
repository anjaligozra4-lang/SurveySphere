from collections import Counter
from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, status
import numpy as np
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.permissions import ROLE_ADMIN, ROLE_SUPERVISOR
from app.models.quality import QualityFlag, ResponseReview
from app.models.response import ResponseAnswer, SurveyResponse
from app.models.survey import Question, SurveyAssignment, SurveyLocation
from app.models.task import Task, TaskHistory
from app.models.team import Team
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.task_service import notify_task_worker_event
from app.services.task_service import haversine_km


def compute_deterministic_flags(
    *,
    duration_seconds: int | None,
    questions_count: int,
    answer_texts: list[str],
    numeric_checks: list[tuple[str, float, dict]],
    gps_distance_meters: float | None,
    allowed_radius_meters: int | None,
    recent_same_location_count: int,
    recent_worker_submissions_count: int,
    missing_required_count: int,
    duplicate_answer_match: bool,
) -> list[dict]:
    flags: list[dict] = []

    if missing_required_count > 0:
        flags.append(
            {
                "rule_code": "MISSING_REQUIRED",
                "detector_type": "rule",
                "severity": "high",
                "score_impact": min(40.0, missing_required_count * 15.0),
                "explanation": f"{missing_required_count} required question(s) have missing values.",
            }
        )

    min_expected_seconds = max(10, questions_count * 2)
    if duration_seconds is not None and questions_count >= 3 and duration_seconds < min_expected_seconds:
        flags.append(
            {
                "rule_code": "TOO_FAST_COMPLETION",
                "detector_type": "rule",
                "severity": "medium",
                "score_impact": 20.0,
                "explanation": (
                    f"Completed in {duration_seconds}s, faster than expected minimum "
                    f"({min_expected_seconds}s for {questions_count} questions)."
                ),
            }
        )

    non_empty = [t.strip().lower() for t in answer_texts if t and t.strip()]
    if len(non_empty) >= 4:
        most_common_val, freq = Counter(non_empty).most_common(1)[0]
        if freq >= max(4, int(len(non_empty) * 0.75)):
            flags.append(
                {
                    "rule_code": "REPEATED_ANSWERS",
                    "detector_type": "rule",
                    "severity": "medium",
                    "score_impact": 18.0,
                    "explanation": f"Answer '{most_common_val[:40]}' repeated across {freq} questions.",
                }
            )

    for q_text, num_val, rules in numeric_checks:
        min_v = rules.get("min_value")
        max_v = rules.get("max_value")
        if min_v is not None and num_val < float(min_v):
            flags.append(
                {
                    "rule_code": "NUMERIC_OUT_OF_RANGE",
                    "detector_type": "rule",
                    "severity": "medium",
                    "score_impact": 15.0,
                    "explanation": f"Value {num_val} on '{q_text[:50]}' is below minimum ({min_v}).",
                }
            )
        if max_v is not None and num_val > float(max_v):
            flags.append(
                {
                    "rule_code": "NUMERIC_OUT_OF_RANGE",
                    "detector_type": "rule",
                    "severity": "medium",
                    "score_impact": 15.0,
                    "explanation": f"Value {num_val} on '{q_text[:50]}' exceeds maximum ({max_v}).",
                }
            )

    if (
        gps_distance_meters is not None
        and allowed_radius_meters is not None
        and gps_distance_meters > allowed_radius_meters
    ):
        flags.append(
            {
                "rule_code": "OUTSIDE_SURVEY_ZONE",
                "detector_type": "rule",
                "severity": "high",
                "score_impact": 25.0,
                "explanation": (
                    f"Submission GPS is {int(gps_distance_meters)}m away from assigned zone "
                    f"(allowed radius: {allowed_radius_meters}m)."
                ),
            }
        )

    if recent_same_location_count >= 3:
        flags.append(
            {
                "rule_code": "MULTIPLE_SAME_LOCATION",
                "detector_type": "rule",
                "severity": "medium",
                "score_impact": 15.0,
                "explanation": (
                    f"{recent_same_location_count} other recent submissions originated within ~20m "
                    "of these coordinates."
                ),
            }
        )

    if recent_worker_submissions_count >= 5:
        flags.append(
            {
                "rule_code": "HIGH_SUBMISSION_FREQUENCY",
                "detector_type": "rule",
                "severity": "medium",
                "score_impact": 15.0,
                "explanation": (
                    f"{recent_worker_submissions_count} submissions recorded within the last 10 minutes."
                ),
            }
        )

    if duplicate_answer_match:
        flags.append(
            {
                "rule_code": "DUPLICATE_SUBMISSION_PATTERN",
                "detector_type": "rule",
                "severity": "high",
                "score_impact": 30.0,
                "explanation": "Answer pattern matches an earlier submission on this survey version.",
            }
        )

    return flags


def run_isolation_forest_check(
    feature_history: list[list[float]], current_features: list[float]
) -> dict | None:
    """Advisory anomaly check when >= 15 historical submissions exist; never labels fraud alone."""
    if len(feature_history) < 15:
        return None
    X = np.array(feature_history, dtype=float)
    cur = np.array(current_features, dtype=float)

    try:
        from sklearn.ensemble import IsolationForest

        model = IsolationForest(contamination=0.1, random_state=42)
        model.fit(X)
        is_outlier = bool(model.predict(np.array([cur], dtype=float))[0] == -1)
        method = "Isolation Forest"
    except (ImportError, OSError):
        # Pure-NumPy Modified Z-Score (MAD) fallback when SciPy Cython extensions are blocked.
        medians = np.median(X, axis=0)
        mad = np.median(np.abs(X - medians), axis=0)
        stds = np.std(X, axis=0)
        scale = np.where(mad > 1e-6, 1.4826 * mad, np.where(stds > 1e-6, stds, 1.0))
        z_scores = np.abs(cur - medians) / scale
        is_outlier = bool(np.max(z_scores) > 3.5)
        method = "Robust Statistical Deviation"

    if is_outlier:
        return {
            "rule_code": "ML_ANOMALY_PATTERN",
            "detector_type": "ml",
            "severity": "low",
            "score_impact": 10.0,
            "explanation": (
                f"{method}: statistical pattern (completion duration / numeric profile) differs from "
                "peer submissions. Advisory review indicator only."
            ),
        }
    return None


async def evaluate_response_quality(db: AsyncSession, response: SurveyResponse) -> None:
    # Clear existing flags via explicit async delete instead of touching unloaded relationship
    await db.execute(delete(QualityFlag).where(QualityFlag.response_id == response.id))
    await db.flush()

    questions = list(
        (await db.scalars(select(Question).where(Question.version_id == response.survey_version_id))).all()
    )
    q_by_id = {q.id: q for q in questions}

    answers = list(
        (
            await db.scalars(
                select(ResponseAnswer).where(ResponseAnswer.response_id == response.id)
            )
        ).all()
    )

    answered_ids = {
        a.question_id
        for a in answers
        if a.answer_text not in (None, "") or a.answer_numeric is not None or a.answer_json is not None
    }
    missing_req = sum(
        1 for q in questions if q.is_required and not q.conditions and q.id not in answered_ids
    )

    answer_texts = [a.answer_text for a in answers if a.answer_text is not None]
    numeric_checks: list[tuple[str, float, dict]] = []
    for a in answers:
        q = q_by_id.get(a.question_id)
        if q and a.answer_numeric is not None and q.validation_rules_json:
            numeric_checks.append((q.text, a.answer_numeric, q.validation_rules_json))

    # Location & frequency checks
    gps_dist_m = None
    allowed_radius_m = None
    task = await db.scalar(select(Task).where(Task.id == response.task_id))
    if (
        task
        and task.location_id
        and response.gps_latitude is not None
        and response.gps_longitude is not None
    ):
        loc = await db.scalar(select(SurveyLocation).where(SurveyLocation.id == task.location_id))
        if loc:
            gps_dist_m = (
                haversine_km(
                    loc.latitude, loc.longitude, response.gps_latitude, response.gps_longitude
                )
                * 1000.0
            )
            allowed_radius_m = loc.radius_meters

    now = datetime.now(timezone.utc)
    recent_freq = int(
        (
            await db.scalar(
                select(func.count(SurveyResponse.id)).where(
                    SurveyResponse.worker_id == response.worker_id,
                    SurveyResponse.id != response.id,
                    SurveyResponse.submitted_at >= now - timedelta(minutes=10),
                )
            )
        )
        or 0
    )

    same_loc_count = 0
    if response.gps_latitude is not None and response.gps_longitude is not None:
        nearby_rows = list(
            (
                await db.scalars(
                    select(SurveyResponse).where(
                        SurveyResponse.id != response.id,
                        SurveyResponse.submitted_at >= now - timedelta(minutes=30),
                        SurveyResponse.gps_latitude.is_not(None),
                        SurveyResponse.gps_longitude.is_not(None),
                    )
                )
            ).all()
        )
        for row in nearby_rows:
            if (
                row.gps_latitude is not None
                and row.gps_longitude is not None
                and haversine_km(
                    response.gps_latitude,
                    response.gps_longitude,
                    row.gps_latitude,
                    row.gps_longitude,
                )
                * 1000.0
                <= 20.0
            ):
                same_loc_count += 1

    flags = compute_deterministic_flags(
        duration_seconds=response.duration_seconds,
        questions_count=len(questions),
        answer_texts=answer_texts,
        numeric_checks=numeric_checks,
        gps_distance_meters=gps_dist_m,
        allowed_radius_meters=allowed_radius_m,
        recent_same_location_count=same_loc_count,
        recent_worker_submissions_count=recent_freq,
        missing_required_count=missing_req,
        duplicate_answer_match=False,
    )

    # Optional ML Isolation Forest when >= 15 peer responses exist
    peers = list(
        (
            await db.scalars(
                select(SurveyResponse)
                .options(selectinload(SurveyResponse.answers))
                .where(
                    SurveyResponse.survey_version_id == response.survey_version_id,
                    SurveyResponse.id != response.id,
                    SurveyResponse.status != "draft",
                )
                .limit(200)
            )
        ).all()
    )
    if len(peers) >= 15:
        def _feat(r: SurveyResponse) -> list[float]:
            dur = float(r.duration_seconds or 0)
            ans_cnt = float(len(r.answers))
            nums = [a.answer_numeric for a in r.answers if a.answer_numeric is not None]
            num_mean = float(sum(nums) / len(nums)) if nums else 0.0
            texts = [a.answer_text or "" for a in r.answers if a.answer_text]
            uniq_ratio = float(len(set(texts)) / len(texts)) if texts else 1.0
            return [dur, ans_cnt, num_mean, uniq_ratio]

        ml_flag = run_isolation_forest_check([_feat(p) for p in peers], _feat(response))
        if ml_flag:
            flags.append(ml_flag)

    total_impact = sum(f["score_impact"] for f in flags)
    score = max(0.0, round(100.0 - total_impact, 1))
    risk = "low" if score >= 80 else ("medium" if score >= 50 else "high")

    response.quality_score = score
    response.risk_level = risk
    for f in flags:
        db.add(
            QualityFlag(
                response_id=response.id,
                rule_code=f["rule_code"],
                detector_type=f["detector_type"],
                severity=f["severity"],
                score_impact=f["score_impact"],
                explanation=f["explanation"],
            )
        )
    await db.flush()


async def review_survey_response(
    db: AsyncSession,
    *,
    response_id: uuid.UUID,
    decision: str,
    reason: str,
    correction_notes: str | None,
    reviewer: User,
    ip_address: str | None,
) -> SurveyResponse:
    resp = await db.scalar(select(SurveyResponse).where(SurveyResponse.id == response_id))
    if resp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Response not found")
    if resp.status == "draft":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Draft responses cannot be reviewed before submission",
        )
    if resp.status == "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Approved responses are locked and cannot be re-reviewed",
        )

    if reviewer.role and reviewer.role.name == ROLE_SUPERVISOR:
        team_ids = set(
            (await db.scalars(select(Team.id).where(Team.supervisor_id == reviewer.id))).all()
        )
        survey_ids = set(
            (
                await db.scalars(
                    select(SurveyAssignment.survey_id).where(
                        SurveyAssignment.supervisor_id == reviewer.id
                    )
                )
            ).all()
        )
        task = await db.scalar(select(Task).where(Task.id == resp.task_id))
        if task is None or (
            task.team_id not in team_ids
            and task.survey_id not in survey_ids
            and task.assigned_by_id != reviewer.id
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Response is outside your supervised scope",
            )

    resp.status = decision
    db.add(
        ResponseReview(
            response_id=resp.id,
            reviewer_id=reviewer.id,
            decision=decision,
            reason=reason.strip(),
            correction_notes=correction_notes.strip() if correction_notes else None,
        )
    )

    task = await db.scalar(select(Task).where(Task.id == resp.task_id))
    if task:
        prev_task_status = task.status
        if decision == "approved":
            task.status = "completed"
            task.completed_at = datetime.now(timezone.utc)
            from app.services.tracking_service import stop_active_sessions_for_task

            await stop_active_sessions_for_task(
                db, task_id=task.id, actor_id=reviewer.id, task_status=task.status
            )
        elif decision in ("rejected", "correction_requested"):
            task.status = "rejected"
        db.add(
            TaskHistory(
                task_id=task.id,
                changed_by_id=reviewer.id,
                from_status=prev_task_status,
                to_status=task.status,
                note=f"Response {decision}: {reason}",
            )
        )

    await record_audit_log(
        db,
        actor_id=reviewer.id,
        action=f"responses.{decision}",
        resource_type="survey_response",
        resource_id=str(resp.id),
        metadata={"reason": reason},
        ip_address=ip_address,
    )
    notif_type = (
        "response_approved"
        if decision == "approved"
        else ("correction_requested" if decision == "correction_requested" else "response_rejected")
    )
    response_event_type = {
        "approved": "response_approved",
        "rejected": "response_rejected",
        "correction_requested": "response_correction_requested",
    }[decision]
    if task is not None and resp.worker is not None:
        await notify_task_worker_event(
            db,
            task=task,
            worker=resp.worker,
            event_type=response_event_type,
            event_note=reason,
            event_key=f"response-review:{resp.id}:{decision}:{uuid.uuid4()}",
        )
    else:
        await create_notification(
            db,
            user_id=resp.worker_id,
            notif_type=notif_type,
            title=f"Response {decision.replace('_', ' ').title()}",
            body=reason,
            link_url="/worker/submissions",
        )
    await db.commit()
    reloaded = await db.scalar(
        select(SurveyResponse)
        .options(
            selectinload(SurveyResponse.task),
            selectinload(SurveyResponse.worker),
            selectinload(SurveyResponse.answers),
            selectinload(SurveyResponse.attachments),
            selectinload(SurveyResponse.quality_flags),
            selectinload(SurveyResponse.reviews).selectinload(ResponseReview.reviewer),
        )
        .execution_options(populate_existing=True)
        .where(SurveyResponse.id == resp.id)
    )
    assert reloaded is not None
    return reloaded
