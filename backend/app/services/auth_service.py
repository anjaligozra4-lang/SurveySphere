from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, status
import jwt
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.permissions import ROLE_FIELD_WORKER
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
    generate_secure_token,
    hash_password,
    hash_token,
    needs_password_rehash,
    verify_password,
)
from app.models.auth import PasswordResetToken, RefreshToken, UserSession
from app.models.rbac import Role
from app.models.user import User
from app.schemas.auth import RegisterRequest, RegisterResponse, TokenPairResponse, UserSummary
from app.services.audit_service import record_audit_log
from app.services.email_service import (
    send_password_reset_email,
    send_registration_verification_email,
)

settings = get_settings()

login_rate_limiter = SlidingWindowRateLimiter(
    max_attempts=settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
    window_seconds=settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
)
reset_rate_limiter = SlidingWindowRateLimiter(
    max_attempts=5,
    window_seconds=600,
)


def to_user_summary(user: User) -> UserSummary:
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        avatar_url=user.avatar_url,
        role=user.role.name if user.role else "",
        is_active=user.is_active,
        can_create_survey_drafts=user.can_create_survey_drafts,
        last_login_at=user.last_login_at,
        created_at=user.created_at,
    )


async def authenticate_user(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    remember_me: bool,
    expected_role: str | None = None,
    ip_address: str | None,
    user_agent: str | None,
) -> TokenPairResponse:
    normalized_email = email.strip().lower()
    rate_key = f"{ip_address or 'unknown'}:{normalized_email}"
    login_rate_limiter.check(rate_key)

    user = await db.scalar(
        select(User).where(
            User.email == normalized_email,
            User.deleted_at.is_(None),
        )
    )
    if user is None or not verify_password(password, user.password_hash):
        await record_audit_log(
            db,
            actor_id=user.id if user else None,
            action="auth.login_failed",
            resource_type="user",
            resource_id=str(user.id) if user else normalized_email,
            metadata={"reason": "invalid_credentials"},
            ip_address=ip_address,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if not user.is_active:
        await record_audit_log(
            db,
            actor_id=user.id,
            action="auth.login_blocked_inactive",
            resource_type="user",
            resource_id=str(user.id),
            ip_address=ip_address,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Please contact your administrator.",
        )

    if expected_role is not None:
        actual_role = user.role.name if user.role else ""
        if actual_role != expected_role:
            role_labels = {
                "admin": "Admin",
                "supervisor": "Supervisor",
                "field_worker": "Field Worker",
            }
            actual_label = role_labels.get(actual_role, actual_role or "Unknown")
            expected_label = role_labels.get(expected_role, expected_role)
            await record_audit_log(
                db,
                actor_id=user.id,
                action="auth.login_blocked_role_mismatch",
                resource_type="user",
                resource_id=str(user.id),
                metadata={"expected_role": expected_role, "actual_role": actual_role},
                ip_address=ip_address,
            )
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Role mismatch: this account is registered as {actual_label}, "
                    f"not {expected_label}."
                ),
            )

    login_rate_limiter.reset(rate_key)
    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(password)

    now = datetime.now(timezone.utc)
    refresh_days = (
        settings.REMEMBER_ME_REFRESH_DAYS if remember_me else settings.REFRESH_TOKEN_EXPIRE_DAYS
    )
    refresh_delta = timedelta(days=refresh_days)

    session = UserSession(
        user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        remember_me=remember_me,
        expires_at=now + refresh_delta,
        last_seen_at=now,
    )
    db.add(session)
    await db.flush()

    family_id = uuid.uuid4()
    raw_refresh = create_refresh_token(
        user_id=user.id,
        session_id=session.id,
        family_id=family_id,
        expires_delta=refresh_delta,
    )
    refresh_row = RefreshToken(
        session_id=session.id,
        family_id=family_id,
        token_hash=hash_token(raw_refresh),
        expires_at=now + refresh_delta,
    )
    db.add(refresh_row)

    user.last_login_at = now
    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.login_success",
        resource_type="session",
        resource_id=str(session.id),
        metadata={"remember_me": remember_me},
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(user)

    access_token = create_access_token(
        user_id=user.id,
        role_name=user.role.name,
        session_id=session.id,
    )
    return TokenPairResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=to_user_summary(user),
    )


async def rotate_refresh_token(
    db: AsyncSession,
    *,
    raw_refresh_token: str,
    ip_address: str | None,
) -> TokenPairResponse:
    try:
        payload = decode_refresh_token(raw_refresh_token)
        user_id = uuid.UUID(payload["sub"])
        session_id = uuid.UUID(payload["sid"])
        family_id = uuid.UUID(payload["fid"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    token_digest = hash_token(raw_refresh_token)
    token_row = await db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_digest)
    )
    now = datetime.now(timezone.utc)

    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token not recognized",
        )

    # Reuse detection: if a rotated/revoked refresh token is reused, revoke the whole family.
    if token_row.revoked_at is not None or token_row.replaced_by_id is not None:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.execute(
            update(UserSession)
            .where(UserSession.id == session_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await record_audit_log(
            db,
            actor_id=user_id,
            action="auth.refresh_token_reuse_detected",
            resource_type="session",
            resource_id=str(session_id),
            ip_address=ip_address,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. Session revoked.",
        )

    if token_row.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired",
        )

    session = await db.scalar(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
        )
    )
    user = await db.scalar(
        select(User).where(
            User.id == user_id,
            User.deleted_at.is_(None),
            User.is_active.is_(True),
        )
    )
    if session is None or user is None or session.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer active",
        )

    refresh_days = (
        settings.REMEMBER_ME_REFRESH_DAYS if session.remember_me else settings.REFRESH_TOKEN_EXPIRE_DAYS
    )
    refresh_delta = timedelta(days=refresh_days)
    new_raw_refresh = create_refresh_token(
        user_id=user.id,
        session_id=session.id,
        family_id=family_id,
        expires_delta=refresh_delta,
    )
    new_refresh_row = RefreshToken(
        session_id=session.id,
        family_id=family_id,
        token_hash=hash_token(new_raw_refresh),
        expires_at=now + refresh_delta,
    )
    db.add(new_refresh_row)
    await db.flush()

    token_row.revoked_at = now
    token_row.replaced_by_id = new_refresh_row.id
    session.last_seen_at = now
    session.expires_at = now + refresh_delta
    await db.commit()

    access_token = create_access_token(
        user_id=user.id,
        role_name=user.role.name,
        session_id=session.id,
    )
    return TokenPairResponse(
        access_token=access_token,
        refresh_token=new_raw_refresh,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=to_user_summary(user),
    )


async def logout_session(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    ip_address: str | None,
) -> None:
    now = datetime.now(timezone.utc)
    await db.execute(
        update(UserSession)
        .where(UserSession.id == session_id, UserSession.user_id == user_id)
        .values(revoked_at=now)
    )
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.session_id == session_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await record_audit_log(
        db,
        actor_id=user_id,
        action="auth.logout",
        resource_type="session",
        resource_id=str(session_id),
        ip_address=ip_address,
    )
    await db.commit()


async def request_password_reset(
    db: AsyncSession,
    *,
    email: str,
    ip_address: str | None,
) -> None:
    normalized_email = email.strip().lower()
    reset_rate_limiter.check(f"reset:{ip_address or 'unknown'}:{normalized_email}")

    user = await db.scalar(
        select(User).where(
            User.email == normalized_email,
            User.deleted_at.is_(None),
            User.is_active.is_(True),
        )
    )
    if user is None:
        return

    now = datetime.now(timezone.utc)
    await db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=now)
    )

    raw_token = generate_secure_token(32)
    reset_row = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=now + timedelta(minutes=settings.PASSWORD_RESET_EXPIRE_MINUTES),
    )
    db.add(reset_row)
    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.password_reset_requested",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()

    reset_link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
    await send_password_reset_email(user.email, reset_link)


async def reset_password_with_token(
    db: AsyncSession,
    *,
    raw_token: str,
    new_password: str,
    ip_address: str | None,
) -> None:
    now = datetime.now(timezone.utc)
    token_row = await db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(raw_token)
        )
    )
    if token_row is None or token_row.used_at is not None or token_row.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset token is invalid or has expired",
        )

    user = await db.scalar(
        select(User).where(
            User.id == token_row.user_id,
            User.deleted_at.is_(None),
        )
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is unavailable for password reset",
        )
    if not user.is_active:
        if user.role and user.role.name == ROLE_FIELD_WORKER and user.last_login_at is None:
            from app.models.team import TeamMember

            user.is_active = True
            await db.execute(
                update(TeamMember)
                .where(TeamMember.user_id == user.id)
                .values(is_active=True)
            )
            await record_audit_log(
                db,
                actor_id=user.id,
                action="users.worker_activated",
                resource_type="user",
                resource_id=str(user.id),
                ip_address=ip_address,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Account is unavailable for password reset",
            )

    user.password_hash = hash_password(new_password)
    token_row.used_at = now

    # Revoke all existing sessions & refresh tokens after password reset.
    session_ids_result = await db.scalars(
        select(UserSession.id).where(
            UserSession.user_id == user.id, UserSession.revoked_at.is_(None)
        )
    )
    session_ids = list(session_ids_result.all())
    if session_ids:
        await db.execute(
            update(UserSession)
            .where(UserSession.id.in_(session_ids))
            .values(revoked_at=now)
        )
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.session_id.in_(session_ids), RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.password_reset_completed",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    from app.services.email_outbox_service import enqueue_email

    await enqueue_email(
        db,
        event_key=f"password-reset-confirm:{token_row.id}",
        event_type="password_reset_confirmation",
        recipient_email=user.email,
        recipient_user_id=user.id,
        subject=f"{settings.APP_NAME} — Password Reset Confirmation",
        body=(
            f"Hello {getattr(user, 'full_name', None) or user.email},\n\n"
            f"Your {settings.APP_NAME} password has been updated successfully.\n"
            f"All previous active sessions have been signed out for your security.\n\n"
            f"Sign in at: {settings.FRONTEND_URL.rstrip('/')}/login\n\n"
            "If you did not perform this reset, contact your administrator immediately."
        ),
    )
    await db.commit()


async def change_user_password(
    db: AsyncSession,
    *,
    user: User,
    current_password: str,
    new_password: str,
    current_session_id: uuid.UUID,
    ip_address: str | None,
) -> None:
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )

    user.password_hash = hash_password(new_password)
    now = datetime.now(timezone.utc)

    # Revoke other sessions while keeping the active session logged in.
    other_sessions = list(
        (
            await db.scalars(
                select(UserSession.id).where(
                    UserSession.user_id == user.id,
                    UserSession.id != current_session_id,
                    UserSession.revoked_at.is_(None),
                )
            )
        ).all()
    )
    if other_sessions:
        await db.execute(
            update(UserSession)
            .where(UserSession.id.in_(other_sessions))
            .values(revoked_at=now)
        )
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.session_id.in_(other_sessions), RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.password_changed",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()


async def register_user(
    db: AsyncSession,
    *,
    payload: RegisterRequest,
    ip_address: str | None,
) -> RegisterResponse:
    """Register a Field Worker with email ownership verification; block public Admin/Supervisor self-signup."""
    if payload.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Public Admin registration is disabled. Admin accounts require existing Administrator authorization.",
        )
    if payload.role == "supervisor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor registration requires an Administrator invitation or approval.",
        )

    normalized_email = payload.email.strip().lower()
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    worker_role = await db.scalar(select(Role).where(Role.name == ROLE_FIELD_WORKER))
    if worker_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Field Worker role is not configured",
        )

    now = datetime.now(timezone.utc)
    user = User(
        role_id=worker_role.id,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        is_active=True,
        can_create_survey_drafts=False,
    )
    db.add(user)
    await db.flush()

    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.worker_registered",
        resource_type="user",
        resource_id=str(user.id),
        metadata={"role": ROLE_FIELD_WORKER, "is_active": True},
        ip_address=ip_address,
    )
    await db.commit()

    return RegisterResponse(
        message="Field Worker account created. You can now sign in.",
        email=normalized_email,
        role=ROLE_FIELD_WORKER,
        requires_email_verification=False,
        email_sent=False,
    )


async def verify_email_token(
    db: AsyncSession,
    *,
    raw_token: str,
    ip_address: str | None,
) -> None:
    now = datetime.now(timezone.utc)
    token_row = await db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(raw_token)
        )
    )
    if token_row is None or token_row.used_at is not None or token_row.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification link is invalid or has expired",
        )

    user = await db.scalar(
        select(User).where(User.id == token_row.user_id, User.deleted_at.is_(None))
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is unavailable for verification",
        )

    from app.models.team import TeamMember

    user.is_active = True
    token_row.used_at = now
    await db.execute(
        update(TeamMember).where(TeamMember.user_id == user.id).values(is_active=True)
    )
    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.email_verified",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()


async def resend_verification_email(
    db: AsyncSession,
    *,
    email: str,
    ip_address: str | None,
) -> None:
    """Re-issue a single-use verification token for an inactive Field Worker without disclosing existence."""
    normalized_email = email.strip().lower()
    reset_rate_limiter.check(f"verify-resend:{ip_address or 'unknown'}:{normalized_email}")

    user = await db.scalar(
        select(User).where(
            User.email == normalized_email,
            User.deleted_at.is_(None),
            User.is_active.is_(False),
        )
    )
    if user is None or not user.role or user.role.name != ROLE_FIELD_WORKER:
        return

    now = datetime.now(timezone.utc)
    await db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=now)
    )
    raw_token = generate_secure_token(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(hours=24),
        )
    )
    verification_link = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={raw_token}"
    email_sent, _ = await send_registration_verification_email(
        recipient_email=normalized_email,
        full_name=user.full_name,
        verification_link=verification_link,
        expires_hours=24,
    )
    await record_audit_log(
        db,
        actor_id=user.id,
        action="auth.verification_resent",
        resource_type="user",
        resource_id=str(user.id),
        metadata={"email_sent": email_sent},
        ip_address=ip_address,
    )
    await db.commit()
