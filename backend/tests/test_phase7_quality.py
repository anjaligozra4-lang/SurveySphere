import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from app.core.permissions import ROLE_FIELD_WORKER, get_current_user
from app.main import app
from app.services.quality_service import (
    compute_deterministic_flags,
    run_isolation_forest_check,
)


def test_deterministic_quality_flags_explain_fast_repeated_and_geofence() -> None:
    flags = compute_deterministic_flags(
        duration_seconds=4,
        questions_count=6,
        answer_texts=["Yes", "Yes", "Yes", "Yes", "Yes"],
        numeric_checks=[("Household size", 200.0, {"min_value": 1, "max_value": 30})],
        gps_distance_meters=1250.0,
        allowed_radius_meters=500,
        recent_same_location_count=3,
        recent_worker_submissions_count=5,
        missing_required_count=1,
        duplicate_answer_match=False,
    )
    codes = {f["rule_code"] for f in flags}
    assert {
        "MISSING_REQUIRED",
        "TOO_FAST_COMPLETION",
        "REPEATED_ANSWERS",
        "NUMERIC_OUT_OF_RANGE",
        "OUTSIDE_SURVEY_ZONE",
        "MULTIPLE_SAME_LOCATION",
        "HIGH_SUBMISSION_FREQUENCY",
    }.issubset(codes)
    assert all(f["explanation"] for f in flags)


def test_isolation_forest_requires_minimum_history_and_flags_extreme_outlier() -> None:
    # Under 15 records -> returns None cleanly
    assert run_isolation_forest_check([[60.0, 5.0, 3.0, 1.0]] * 10, [1.0, 5.0, 99.0, 0.2]) is None

    peers = [[60.0 + i, 5.0 + (i % 3), 10.0 + (i % 4), 0.85 + 0.01 * (i % 5)] for i in range(25)]
    outlier_flag = run_isolation_forest_check(peers, [1.0, 1.0, 9999.0, 0.05])
    assert outlier_flag is not None
    assert outlier_flag["detector_type"] == "ml"
    assert "Advisory" in outlier_flag["explanation"]


def test_worker_cannot_review_responses() -> None:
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
        res = client.post(
            f"/api/v1/responses/{uuid.uuid4()}/review",
            json={"decision": "approved", "reason": "Self approval attempt"},
        )
        assert res.status_code == 403
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_review_rejects_draft_and_locked_approved_responses() -> None:
    """Draft responses cannot be reviewed and already approved responses are locked."""
    from fastapi import HTTPException
    from app.services import quality_service

    admin = SimpleNamespace(id=uuid.uuid4(), role=SimpleNamespace(name="admin"))

    class DraftDB:
        async def scalar(self, _stmt):
            return SimpleNamespace(id=uuid.uuid4(), status="draft", task_id=uuid.uuid4())

    with pytest.raises(HTTPException) as exc_draft:
        await quality_service.review_survey_response(
            DraftDB(),  # type: ignore[arg-type]
            response_id=uuid.uuid4(),
            decision="approved",
            reason="Approve draft",
            correction_notes=None,
            reviewer=admin,  # type: ignore[arg-type]
            ip_address="127.0.0.1",
        )
    assert exc_draft.value.status_code == 400

    class ApprovedDB:
        async def scalar(self, _stmt):
            return SimpleNamespace(id=uuid.uuid4(), status="approved", task_id=uuid.uuid4())

    with pytest.raises(HTTPException) as exc_approved:
        await quality_service.review_survey_response(
            ApprovedDB(),  # type: ignore[arg-type]
            response_id=uuid.uuid4(),
            decision="rejected",
            reason="Reverse approval",
            correction_notes=None,
            reviewer=admin,  # type: ignore[arg-type]
            ip_address="127.0.0.1",
        )
    assert exc_approved.value.status_code == 400
