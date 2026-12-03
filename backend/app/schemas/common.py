import re
from typing import Annotated

from pydantic import BeforeValidator

_EMAIL_RE = re.compile(
    r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$"
)


def validate_app_email(value: object) -> str:
    """Validate and normalize email addresses including internal/local domains like .local."""
    if not isinstance(value, str):
        raise ValueError("Email must be a valid string")
    cleaned = value.strip().lower()
    if not cleaned or len(cleaned) > 255:
        raise ValueError("Please enter a valid email address")
    if ".." in cleaned or not _EMAIL_RE.match(cleaned):
        raise ValueError("Please enter a valid email address")
    return cleaned


AppEmail = Annotated[str, BeforeValidator(validate_app_email)]
