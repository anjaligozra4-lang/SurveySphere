from email.message import EmailMessage
import logging

import aiosmtplib

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


async def send_password_reset_email(recipient_email: str, reset_link: str) -> bool:
    """Send password reset email when SMTP is enabled and configured."""
    if not settings.SMTP_ENABLED or not settings.SMTP_HOST:
        logger.info("SMTP not enabled; skipped external password reset delivery.")
        return False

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

    try:
        await aiosmtplib.send(
            msg,
            hostname=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            username=settings.SMTP_USER or None,
            password=settings.SMTP_PASSWORD or None,
            start_tls=settings.SMTP_USE_TLS,
        )
        return True
    except Exception as exc:
        logger.warning("SMTP password reset delivery failed: %s", type(exc).__name__)
        return False
