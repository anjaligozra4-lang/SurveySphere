from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.core.security import generate_secure_token, hash_password, hash_token
from app.models.audit import AuditLog
from app.models.auth import PasswordResetToken, RefreshToken, UserSession
from app.models.rbac import Role
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.auth import UserSummary
from app.schemas.users import (
    AuditActivityItem,
    UserActivityResponse,
    UserCreateRequest,
    UserListResponse,
    UserResetAccessRequest,
    UserUpdateRequest,
    WorkerInvitationOut,
    WorkerInviteRequest,
)
from app.services.audit_service import record_audit_log
from app.services.auth_service import to_user_summary
from app.services.email_service import send_password_reset_email, send_worker_invitation_email

settings = get_settings()


async def list_users(
    db: AsyncSession,
    *,
    search: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    limit: int = 50,
    offset: int = 0,
) -> UserListResponse:
    stmt = select(User).where(User.deleted_at.is_(None))
    if role:
        role_row = await db.scalar(select(Role).where(Role.name == role))
        if role_row is None:
            return UserListResponse(items=[], total=0)
        stmt = stmt.where(User.role_id == role_row.id)
    if is_active is not None:
        stmt = stmt.where(User.is_active.is_(is_active))
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(pattern), User.email.ilike(pattern)))

    total = int((await db.scalar(select(func.count()).select_from(stmt.subquery()))) or 0)
    rows = list(
        (await db.scalars(stmt.order_by(User.created_at.desc()).limit(limit).offset(offset))).all()
    )
    return UserListResponse(items=[to_user_summary(u) for u in rows], total=total)


async def create_user(
    db: AsyncSession,
    *,
    payload: UserCreateRequest,
    actor: User,
    ip_address: str | None,
) -> UserSummary:
    normalized_email = payload.email.strip().lower()
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists",
        )

    role = await db.scalar(select(Role).where(Role.name == payload.role))
    if role is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role specified")

    can_draft = payload.can_create_survey_drafts if payload.role in (ROLE_ADMIN, ROLE_SUPERVISOR) else False
    if payload.role == ROLE_ADMIN:
        can_draft = True

    user = User(
        role_id=role.id,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        is_active=payload.is_active,
        can_create_survey_drafts=can_draft,
    )
    db.add(user)
    await db.flush()

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.created",
        resource_type="user",
        resource_id=str(user.id),
        metadata={"role": payload.role, "email": normalized_email},
        ip_address=ip_address,
    )
    from app.services.email_outbox_service import enqueue_email

    await enqueue_email(
        db,
        event_key=f"user-created:{user.id}",
        event_type="user_account_created",
        recipient_email=normalized_email,
        recipient_user_id=user.id,
        subject=f"Welcome to {settings.APP_NAME} — Account Created",
        body=(
            f"Hello {user.full_name},\n\n"
            f"An administrator has created your {settings.APP_NAME} account ({payload.role.replace('_', ' ')}).\n"
            f"Login Email: {normalized_email}\n\n"
            f"Sign in at: {settings.FRONTEND_URL.rstrip('/')}/login\n"
            "If you do not have your password yet, use Forgot Password on the login page to set one."
        ),
    )
    await db.commit()
    await db.refresh(user)
    return to_user_summary(user)


async def get_user_by_id(db: AsyncSession, user_id: uuid.UUID) -> User:
    user = await db.scalar(
        select(User).where(User.id == user_id, User.deleted_at.is_(None))
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


async def _ensure_another_active_admin(db: AsyncSession, target_user: User) -> None:
    if target_user.role and target_user.role.name == ROLE_ADMIN and target_user.is_active:
        admin_role = await db.scalar(select(Role).where(Role.name == ROLE_ADMIN))
        if admin_role:
            active_admins = int(
                (
                    await db.scalar(
                        select(func.count(User.id)).where(
                            User.role_id == admin_role.id,
                            User.is_active.is_(True),
                            User.deleted_at.is_(None),
                            User.id != target_user.id,
                        )
                    )
                )
                or 0
            )
            if active_admins == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot deactivate or demote the last active administrator",
                )


async def update_user(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    actor: User,
    ip_address: str | None,
) -> UserSummary:
    user = await get_user_by_id(db, user_id)

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip() or None

    if payload.role is not None and (user.role is None or payload.role != user.role.name):
        if user.id == actor.id and payload.role != ROLE_ADMIN:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Administrators cannot demote their own active account",
            )
        await _ensure_another_active_admin(db, user)
        new_role = await db.scalar(select(Role).where(Role.name == payload.role))
        if new_role is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role")
        user.role_id = new_role.id
        if payload.role == ROLE_ADMIN:
            user.can_create_survey_drafts = True
        elif payload.role != ROLE_SUPERVISOR:
            user.can_create_survey_drafts = False

    if payload.can_create_survey_drafts is not None:
        effective_role = payload.role or (user.role.name if user.role else "")
        if effective_role == ROLE_SUPERVISOR:
            user.can_create_survey_drafts = payload.can_create_survey_drafts

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.updated",
        resource_type="user",
        resource_id=str(user.id),
        metadata={"updated_fields": payload.model_dump(exclude_none=True)},
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(user)
    return to_user_summary(user)


async def set_user_active_status(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    active: bool,
    actor: User,
    ip_address: str | None,
) -> UserSummary:
    user = await get_user_by_id(db, user_id)
    if not active:
        if user.id == actor.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot deactivate your own account",
            )
        await _ensure_another_active_admin(db, user)

    user.is_active = active
    if not active:
        now = datetime.now(timezone.utc)
        session_ids = list(
            (await db.scalars(select(UserSession.id).where(UserSession.user_id == user.id))).all()
        )
        if session_ids:
            await db.execute(
                update(UserSession)
                .where(UserSession.id.in_(session_ids), UserSession.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            await db.execute(
                update(RefreshToken)
                .where(RefreshToken.session_id.in_(session_ids), RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.activated" if active else "users.deactivated",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(user)
    return to_user_summary(user)


async def soft_delete_user(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> None:
    user = await get_user_by_id(db, user_id)
    if user.id == actor.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own active account",
        )
    await _ensure_another_active_admin(db, user)

    now = datetime.now(timezone.utc)
    user.is_active = False
    user.deleted_at = now
    session_ids = list(
        (await db.scalars(select(UserSession.id).where(UserSession.user_id == user.id))).all()
    )
    if session_ids:
        await db.execute(
            update(UserSession)
            .where(UserSession.id.in_(session_ids), UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.session_id.in_(session_ids), RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.deleted",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()


async def reset_user_access(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    payload: UserResetAccessRequest,
    actor: User,
    ip_address: str | None,
) -> str:
    user = await get_user_by_id(db, user_id)
    now = datetime.now(timezone.utc)

    # Revoke all active sessions first.
    session_ids = list(
        (await db.scalars(select(UserSession.id).where(UserSession.user_id == user.id))).all()
    )
    if session_ids:
        await db.execute(
            update(UserSession)
            .where(UserSession.id.in_(session_ids), UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.session_id.in_(session_ids), RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    if payload.new_password:
        user.password_hash = hash_password(payload.new_password)
        message = "User sessions revoked and password updated securely."
    else:
        raw_token = generate_secure_token(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=now + timedelta(minutes=settings.PASSWORD_RESET_EXPIRE_MINUTES),
            )
        )
        if payload.send_reset_email:
            reset_link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
            await send_password_reset_email(user.email, reset_link)
        message = "User sessions revoked and single-use reset token issued."

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.access_reset",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()
    return message


async def get_user_activity(db: AsyncSession, user_id: uuid.UUID) -> UserActivityResponse:
    user = await get_user_by_id(db, user_id)
    now = datetime.now(timezone.utc)
    active_sessions = int(
        (
            await db.scalar(
                select(func.count(UserSession.id)).where(
                    UserSession.user_id == user.id,
                    UserSession.revoked_at.is_(None),
                    UserSession.expires_at > now,
                )
            )
        )
        or 0
    )
    logs = list(
        (
            await db.scalars(
                select(AuditLog)
                .where(or_(AuditLog.actor_id == user.id, AuditLog.resource_id == str(user.id)))
                .order_by(AuditLog.created_at.desc())
                .limit(25)
            )
        ).all()
    )
    return UserActivityResponse(
        user=to_user_summary(user),
        active_session_count=active_sessions,
        recent_audit_events=[
            AuditActivityItem(
                id=log.id,
                action=log.action,
                resource_type=log.resource_type,
                resource_id=log.resource_id,
                metadata_json=log.metadata_json,
                ip_address=log.ip_address,
                created_at=log.created_at,
            )
            for log in logs
        ],
    )


async def _resolve_team_and_supervisor(
    db: AsyncSession,
    *,
    team_id: uuid.UUID | None,
    supervisor_id: uuid.UUID | None,
) -> tuple[Team | None, str | None]:
    team = None
    sup_name: str | None = None
    if team_id is not None:
        team = await db.scalar(select(Team).where(Team.id == team_id))
        if team is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")
        if team.supervisor:
            sup_name = team.supervisor.full_name
    if supervisor_id is not None:
        sup = await db.scalar(
            select(User).where(User.id == supervisor_id, User.deleted_at.is_(None))
        )
        if sup is None or sup.role is None or sup.role.name != ROLE_SUPERVISOR:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assigned supervisor must be an active Supervisor",
            )
        sup_name = sup.full_name
    return team, sup_name


async def invite_field_worker(
    db: AsyncSession,
    *,
    payload: WorkerInviteRequest,
    actor: User,
    ip_address: str | None,
) -> WorkerInvitationOut:
    normalized_email = payload.email.strip().lower()
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists",
        )

    worker_role = await db.scalar(select(Role).where(Role.name == ROLE_FIELD_WORKER))
    if worker_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Field Worker role is not configured",
        )

    team, sup_name = await _resolve_team_and_supervisor(
        db, team_id=payload.team_id, supervisor_id=payload.supervisor_id
    )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=48)
    user = User(
        role_id=worker_role.id,
        email=normalized_email,
        password_hash=hash_password(generate_secure_token(32)),
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        is_active=False,
        can_create_survey_drafts=False,
    )
    db.add(user)
    await db.flush()

    if team is not None:
        db.add(TeamMember(team_id=team.id, user_id=user.id, is_active=False))

    raw_token = generate_secure_token(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=expires_at,
        )
    )

    email_sent = False
    email_error: str | None = None
    if payload.send_invitation_email:
        activation_link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
        email_sent, email_error = await send_worker_invitation_email(
            recipient_email=normalized_email,
            worker_name=user.full_name,
            activation_link=activation_link,
            team_name=team.name if team else None,
            supervisor_name=sup_name,
            expires_hours=48,
        )

    inv_status = "pending" if email_sent or not payload.send_invitation_email else "failed"
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.worker_invited",
        resource_type="user",
        resource_id=str(user.id),
        metadata={
            "email": normalized_email,
            "team_id": str(team.id) if team else None,
            "team_name": team.name if team else None,
            "supervisor_name": sup_name,
            "email_sent": email_sent,
            "email_error": email_error,
        },
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(user)

    return WorkerInvitationOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        team_id=team.id if team else None,
        team_name=team.name if team else None,
        supervisor_name=sup_name,
        is_active=user.is_active,
        invitation_status=inv_status,  # type: ignore[arg-type]
        expires_at=expires_at,
        email_sent=email_sent,
        email_error=email_error,
        created_at=user.created_at,
    )


async def list_worker_invitations(db: AsyncSession) -> list[WorkerInvitationOut]:
    worker_role = await db.scalar(select(Role).where(Role.name == ROLE_FIELD_WORKER))
    if worker_role is None:
        return []

    workers = list(
        (
            await db.scalars(
                select(User)
                .where(User.role_id == worker_role.id, User.deleted_at.is_(None))
                .order_by(User.created_at.desc())
                .limit(200)
            )
        ).all()
    )
    now = datetime.now(timezone.utc)
    results: list[WorkerInvitationOut] = []

    for w in workers:
        latest_invite_log = await db.scalar(
            select(AuditLog)
            .where(
                AuditLog.resource_type == "user",
                AuditLog.resource_id == str(w.id),
                AuditLog.action.in_(
                    [
                        "users.worker_invited",
                        "users.worker_invitation_cancelled",
                        "auth.worker_registered",
                        "auth.email_verified",
                    ]
                ),
            )
            .order_by(AuditLog.created_at.desc())
        )

        membership = await db.scalar(
            select(TeamMember).where(TeamMember.user_id == w.id).order_by(TeamMember.id.desc())
        )
        team = (
            await db.scalar(select(Team).where(Team.id == membership.team_id))
            if membership
            else None
        )
        meta = latest_invite_log.metadata_json if latest_invite_log and isinstance(latest_invite_log.metadata_json, dict) else {}
        team_name = team.name if team else meta.get("team_name")
        sup_name = (
            team.supervisor.full_name
            if team and team.supervisor
            else meta.get("supervisor_name")
        )
        latest_token = await db.scalar(
            select(PasswordResetToken)
            .where(PasswordResetToken.user_id == w.id)
            .order_by(PasswordResetToken.created_at.desc())
        )
        email_sent = bool(meta.get("email_sent", False))
        email_error = meta.get("email_error")

        if w.is_active:
            inv_status = "accepted"
        elif latest_invite_log and latest_invite_log.action == "users.worker_invitation_cancelled":
            inv_status = "cancelled"
        elif email_error and not email_sent:
            inv_status = "failed"
        elif latest_token is None or latest_token.used_at is not None or latest_token.expires_at <= now:
            inv_status = "expired"
        else:
            inv_status = "pending"

        from app.models.task import Task

        worker_tasks = list(
            (
                await db.scalars(
                    select(Task).where(Task.assigned_to_id == w.id).order_by(Task.created_at.desc())
                )
            ).all()
        )
        campaigns = list(
            dict.fromkeys(
                (t.parent_campaign.title if getattr(t, "parent_campaign", None) else t.survey.title)
                for t in worker_tasks
                if getattr(t, "survey", None) or getattr(t, "parent_campaign", None)
            )
        )

        results.append(
            WorkerInvitationOut(
                user_id=w.id,
                full_name=w.full_name,
                email=w.email,
                phone=w.phone,
                team_id=team.id if team else None,
                team_name=team_name,
                supervisor_name=sup_name,
                is_active=w.is_active,
                invitation_status=inv_status,  # type: ignore[arg-type]
                expires_at=latest_token.expires_at if latest_token else None,
                email_sent=email_sent,
                email_error=email_error,
                assigned_tasks_count=len(worker_tasks),
                assigned_campaigns=campaigns,
                created_at=w.created_at,
            )
        )
    return results


async def resend_worker_invitation(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> WorkerInvitationOut:
    user = await get_user_by_id(db, user_id)
    if user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Worker account is already active",
        )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=48)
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
            expires_at=expires_at,
        )
    )

    membership = await db.scalar(select(TeamMember).where(TeamMember.user_id == user.id))
    team = await db.scalar(select(Team).where(Team.id == membership.team_id)) if membership else None
    sup_name = team.supervisor.full_name if team and team.supervisor else None

    activation_link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
    email_sent, email_error = await send_worker_invitation_email(
        recipient_email=user.email,
        worker_name=user.full_name,
        activation_link=activation_link,
        team_name=team.name if team else None,
        supervisor_name=sup_name,
        expires_hours=48,
    )
    inv_status = "pending" if email_sent else "failed"
    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.worker_invited",
        resource_type="user",
        resource_id=str(user.id),
        metadata={
            "email": user.email,
            "team_id": str(team.id) if team else None,
            "team_name": team.name if team else None,
            "supervisor_name": sup_name,
            "email_sent": email_sent,
            "email_error": email_error,
            "resent": True,
        },
        ip_address=ip_address,
    )
    await db.commit()

    return WorkerInvitationOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        team_id=team.id if team else None,
        team_name=team.name if team else None,
        supervisor_name=sup_name,
        is_active=user.is_active,
        invitation_status=inv_status,  # type: ignore[arg-type]
        expires_at=expires_at,
        email_sent=email_sent,
        email_error=email_error,
        created_at=user.created_at,
    )


async def cancel_worker_invitation(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    actor: User,
    ip_address: str | None,
) -> WorkerInvitationOut:
    user = await get_user_by_id(db, user_id)
    if user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot cancel invitation for an already active worker",
        )

    now = datetime.now(timezone.utc)
    await db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=now)
    )
    membership = await db.scalar(select(TeamMember).where(TeamMember.user_id == user.id))
    team = await db.scalar(select(Team).where(Team.id == membership.team_id)) if membership else None
    sup_name = team.supervisor.full_name if team and team.supervisor else None

    await record_audit_log(
        db,
        actor_id=actor.id,
        action="users.worker_invitation_cancelled",
        resource_type="user",
        resource_id=str(user.id),
        metadata={"email": user.email},
        ip_address=ip_address,
    )
    await db.commit()

    return WorkerInvitationOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        team_id=team.id if team else None,
        team_name=team.name if team else None,
        supervisor_name=sup_name,
        is_active=user.is_active,
        invitation_status="cancelled",
        expires_at=None,
        email_sent=False,
        email_error=None,
        created_at=user.created_at,
    )
