from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import get_current_user
from app.models.auth import RefreshToken, UserSession
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    MessageResponse,
    ProfileUpdateRequest,
    RefreshRequest,
    RegisterRequest,
    RegisterResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SessionInfo,
    TokenPairResponse,
    UserSummary,
    VerifyEmailRequest,
)
from app.services.audit_service import record_audit_log
from app.services.auth_service import (
    authenticate_user,
    change_user_password,
    logout_session,
    register_user,
    request_password_reset,
    resend_verification_email,
    reset_password_with_token,
    rotate_refresh_token,
    to_user_summary,
    verify_email_token,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


@router.post("/login", response_model=TokenPairResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenPairResponse:
    return await authenticate_user(
        db,
        email=payload.email,
        password=payload.password,
        remember_me=payload.remember_me,
        expected_role=payload.expected_role,
        ip_address=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )


@router.post("/register", response_model=RegisterResponse, status_code=201)
async def register(
    payload: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> RegisterResponse:
    return await register_user(db, payload=payload, ip_address=_client_ip(request))


@router.post("/verify-email", response_model=MessageResponse)
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await verify_email_token(db, raw_token=payload.token, ip_address=_client_ip(request))
    return MessageResponse(
        message="Email verified! Your Field Worker account is now active. You can sign in."
    )


@router.post("/resend-verification", response_model=MessageResponse)
async def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await resend_verification_email(db, email=payload.email, ip_address=_client_ip(request))
    return MessageResponse(
        message="If an unverified Field Worker account matches that email, a fresh verification link has been sent."
    )


@router.get("/me/team-context")
async def get_my_team_context(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | None]:
    from app.models.team import Team, TeamMember

    membership = await db.scalar(
        select(TeamMember).where(
            TeamMember.user_id == current_user.id,
            TeamMember.is_active.is_(True),
        )
    )
    if membership is None:
        return {"team_id": None, "team_name": None, "supervisor_name": None}
    team = await db.scalar(select(Team).where(Team.id == membership.team_id))
    return {
        "team_id": str(team.id) if team else None,
        "team_name": team.name if team else None,
        "supervisor_name": team.supervisor.full_name if team and team.supervisor else None,
    }


@router.post("/refresh", response_model=TokenPairResponse)
async def refresh(
    payload: RefreshRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenPairResponse:
    return await rotate_refresh_token(
        db,
        raw_refresh_token=payload.refresh_token,
        ip_address=_client_ip(request),
    )


@router.post("/logout", response_model=MessageResponse)
async def logout(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await logout_session(
        db,
        user_id=current_user.id,
        session_id=request.state.session_id,
        ip_address=_client_ip(request),
    )
    return MessageResponse(message="Logged out successfully")


@router.post("/forgot-password", response_model=MessageResponse)
async def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await request_password_reset(
        db,
        email=payload.email,
        ip_address=_client_ip(request),
    )
    return MessageResponse(
        message="If an active account matches that email, password reset instructions have been processed."
    )


@router.post("/reset-password", response_model=MessageResponse)
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await reset_password_with_token(
        db,
        raw_token=payload.token,
        new_password=payload.new_password,
        ip_address=_client_ip(request),
    )
    return MessageResponse(message="Password has been reset successfully.")


@router.post("/change-password", response_model=MessageResponse)
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await change_user_password(
        db,
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
        current_session_id=request.state.session_id,
        ip_address=_client_ip(request),
    )
    return MessageResponse(message="Password updated successfully.")


@router.get("/me", response_model=UserSummary)
async def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return to_user_summary(current_user)


@router.patch("/me", response_model=UserSummary)
async def update_me(
    payload: ProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        current_user.phone = payload.phone.strip() or None
    if payload.avatar_url is not None:
        current_user.avatar_url = payload.avatar_url.strip() or None

    await record_audit_log(
        db,
        actor_id=current_user.id,
        action="user.profile_updated",
        resource_type="user",
        resource_id=str(current_user.id),
        ip_address=_client_ip(request),
    )
    await db.commit()
    await db.refresh(current_user)
    return to_user_summary(current_user)


@router.get("/sessions", response_model=list[SessionInfo])
async def list_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SessionInfo]:
    rows = list(
        (
            await db.scalars(
                select(UserSession)
                .where(
                    UserSession.user_id == current_user.id,
                    UserSession.revoked_at.is_(None),
                )
                .order_by(UserSession.last_seen_at.desc())
            )
        ).all()
    )
    current_sid = request.state.session_id
    return [
        SessionInfo(
            id=row.id,
            ip_address=row.ip_address,
            user_agent=row.user_agent,
            remember_me=row.remember_me,
            expires_at=row.expires_at,
            last_seen_at=row.last_seen_at,
            created_at=row.created_at,
            is_current=row.id == current_sid,
        )
        for row in rows
    ]


@router.delete("/sessions/{session_id}", response_model=MessageResponse)
async def revoke_session(
    session_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    session_row = await db.scalar(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == current_user.id,
            UserSession.revoked_at.is_(None),
        )
    )
    if session_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    now = datetime.now(timezone.utc)
    session_row.revoked_at = now
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.session_id == session_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await record_audit_log(
        db,
        actor_id=current_user.id,
        action="auth.session_revoked",
        resource_type="session",
        resource_id=str(session_id),
        ip_address=_client_ip(request),
    )
    await db.commit()
    return MessageResponse(message="Session revoked")
