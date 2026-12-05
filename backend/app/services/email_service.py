from email.message import EmailMessage
import logging

import aiosmtplib

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


async def send_password_reset_email(recipient_email: str, reset_link: str) -> bool:
    """Send password reset email when SMTP is enabled and configured."""
    msg = EmailMessage()
    msg["From"] = settings.EMAIL_FROM
    msg["To"] = recipient_email
    msg["Subject"] = f"{settings.APP_NAME} — Password Reset Request"
    msg.set_content(
        f"You requested a password reset for your {settings.APP_NAME} account.\n\n"
        f"Use this single-use link within {settings.PASSWORD_RESET_EXPIRE_MINUTES} minutes:\n"
        f"{reset_link}\n\n"
        "If you did not request this, you can safely ignore this email."
    )
    sent, _ = await _send_smtp_message(msg, context_label="password reset")
    return sent


async def _send_smtp_message(msg: EmailMessage, *, context_label: str) -> tuple[bool, str | None]:
    """Send an EmailMessage via configured SMTP and return (delivered, error_summary)."""
    if not settings.SMTP_ENABLED or not settings.SMTP_HOST:
        logger.info("SMTP not enabled; skipped %s delivery.", context_label)
        return False, "SMTP delivery is not enabled"

    use_implicit_tls = settings.SMTP_PORT == 465
    use_start_tls = bool(settings.SMTP_USE_TLS) and not use_implicit_tls
    try:
        await aiosmtplib.send(
            msg,
            hostname=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            username=settings.SMTP_USER or None,
            password=settings.SMTP_PASSWORD or None,
            use_tls=use_implicit_tls,
            start_tls=use_start_tls,
            timeout=15,
        )
        return True, None
    except Exception as exc:
        err_name = type(exc).__name__
        logger.warning("SMTP %s delivery failed: %s", context_label, err_name)
        return False, f"SMTP delivery failed ({err_name})"


async def send_worker_invitation_email(
    *,
    recipient_email: str,
    worker_name: str,
    activation_link: str,
    team_name: str | None = None,
    supervisor_name: str | None = None,
    expires_hours: int = 48,
) -> tuple[bool, str | None]:
    """Send a real account activation invitation email to a newly invited Field Worker."""
    msg = EmailMessage()
    msg["From"] = f"{settings.APP_NAME} <{settings.EMAIL_FROM}>"
    msg["To"] = recipient_email
    msg["Subject"] = f"You're Invited to Join {settings.APP_NAME} — Activate Your Field Worker Account"

    team_line = f"Regional Team: {team_name}\n" if team_name else ""
    sup_line = f"Assigned Supervisor: {supervisor_name}\n" if supervisor_name else ""

    msg.set_content(
        f"Hello {worker_name},\n\n"
        f"You have been invited to join {settings.APP_NAME} as a Field Worker.\n\n"
        f"{team_line}"
        f"{sup_line}"
        f"Login Email: {recipient_email}\n\n"
        f"To verify your account and set your password, open this secure single-use activation link "
        f"(valid for {expires_hours} hours):\n"
        f"{activation_link}\n\n"
        f"After setting your password, sign in as Field Worker at:\n"
        f"{settings.FRONTEND_URL.rstrip('/')}/login\n\n"
        f"Need help? Contact support at {settings.EMAIL_FROM}.\n"
    )
    return await _send_smtp_message(msg, context_label="worker invitation")


async def send_task_assignment_email(
    *,
    recipient_email: str,
    worker_name: str,
    assigned_by_name: str,
    task_title: str,
    main_campaign_title: str,
    survey_title: str,
    priority: str,
    deadline_str: str | None,
    team_name: str | None = None,
    district: str | None = None,
    constituency: str | None = None,
    area_name: str | None = None,
    supervisor_name: str | None = None,
    instructions: str | None = None,
    login_link: str,
) -> tuple[bool, str | None]:
    """Send a real survey task assignment notification email to the assigned Field Worker."""
    msg = EmailMessage()
    msg["From"] = f"{settings.APP_NAME} <{settings.EMAIL_FROM}>"
    msg["To"] = recipient_email
    msg["Subject"] = f"New Survey Task Assigned — {settings.APP_NAME}"

    location_parts = [p for p in [area_name, constituency, district] if p]
    location_line = ", ".join(location_parts) if location_parts else "Not specified"

    msg.set_content(
        f"Hello {worker_name},\n\n"
        f"A new field survey task has been assigned to you on {settings.APP_NAME}.\n\n"
        f"Assigned By: {assigned_by_name}\n"
        f"Original Main Campaign: {main_campaign_title}\n"
        f"Survey / Questionnaire: {survey_title}\n"
        f"Task Title: {task_title}\n"
        f"Regional Team: {team_name or 'Unassigned'}\n"
        f"Supervisor: {supervisor_name or 'Not specified'}\n"
        f"District: {district or 'Not specified'}\n"
        f"Constituency / Area: {constituency or area_name or location_line}\n"
        f"Priority: {priority.upper()}\n"
        f"Deadline: {deadline_str or 'No deadline specified'}\n\n"
        f"Instructions:\n{instructions or 'Open the Field Companion to review task details and start collecting responses.'}\n\n"
        f"Sign in with your email ({recipient_email}) to open and complete the survey:\n"
        f"{login_link}\n\n"
        f"Support: {settings.EMAIL_FROM}\n"
    )
    return await _send_smtp_message(msg, context_label="task assignment")


async def send_registration_verification_email(
    *,
    recipient_email: str,
    full_name: str,
    verification_link: str,
    expires_hours: int = 24,
) -> tuple[bool, str | None]:
    """Send an email ownership verification link for newly registered Field Worker accounts."""
    msg = EmailMessage()
    msg["From"] = f"{settings.APP_NAME} <{settings.EMAIL_FROM}>"
    msg["To"] = recipient_email
    msg["Subject"] = f"Verify Your {settings.APP_NAME} Field Worker Account"
    msg.set_content(
        f"Hello {full_name},\n\n"
        f"Thank you for registering as a Field Worker on {settings.APP_NAME}.\n\n"
        f"Verify your email ownership to activate your account (valid for {expires_hours} hours):\n"
        f"{verification_link}\n\n"
        f"Once verified, sign in with {recipient_email} at:\n"
        f"{settings.FRONTEND_URL.rstrip('/')}/login\n\n"
        f"Support: {settings.EMAIL_FROM}\n"
    )
    return await _send_smtp_message(msg, context_label="registration verification")


async def send_notification_email(
    *, recipient_email: str, subject: str, body: str
) -> tuple[bool, str | None]:
    msg = EmailMessage()
    msg["From"] = f"{settings.APP_NAME} <{settings.EMAIL_FROM}>"
    msg["To"] = recipient_email
    msg["Subject"] = subject[:255]
    msg.set_content(body)
    return await _send_smtp_message(msg, context_label="task notification")
