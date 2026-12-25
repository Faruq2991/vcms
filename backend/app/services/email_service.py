"""
Outgoing email over SMTP, which every provider supports.

With no SMTP_HOST set, nothing is sent. In development the message is printed to
the log so links can be used; in production links are never logged.
"""
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.config import get_settings

logger = logging.getLogger("uvicorn.error")
settings = get_settings()
NAME = settings.APP_NAME


def send_now(to: str, subject: str, body: str) -> None:
    """Send and raise on failure."""
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = settings.EMAIL_FROM or settings.SMTP_USER, to, subject
    msg.set_content(body)

    tls = ssl.create_default_context()
    if settings.SMTP_SECURITY == "ssl":
        server = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15, context=tls)
    else:
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
    with server:
        if settings.SMTP_SECURITY == "starttls":
            server.starttls(context=tls)
        if settings.SMTP_USER:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(msg)


def send_email(to: str, subject: str, body: str) -> None:
    """For background tasks: a mail problem is logged and never breaks the request."""
    if not settings.email_enabled:
        if settings.ENVIRONMENT == "development":
            logger.info("Email not configured. Would send to %s: %s\n%s", to, subject, body)
        return
    try:
        send_now(to, subject, body)
    except Exception as exc:
        logger.error("Could not send email '%s': %s", subject, exc)


def _sign(text: str) -> str:
    return f"{text.strip()}\n\n{NAME}, software for clearing agents. Not part of the Nigeria Customs Service or B'Odogwu.\n"


def verify_message(name: str, link: str) -> tuple:
    return "Confirm your email", _sign(f"""
Hello {name},

Confirm this is your email address by opening this link:
{link}

It works once and expires in 24 hours. If you didn't sign up for {NAME}, ignore this email.""")


def reset_message(name: str, link: str) -> tuple:
    return "Reset your password", _sign(f"""
Hello {name},

Someone asked to reset your {NAME} password. To choose a new one, open this link:
{link}

It works once and expires in 1 hour. If this wasn't you, ignore this email. Your password stays the same.""")


def invite_message(organisation: str, link: str) -> tuple:
    return f"You have been invited to {NAME}", _sign(f"""
You have been invited to join {organisation} on {NAME}.

To set your password and join, open this link:
{link}

It works once and expires in 7 days. If you weren't expecting this, ignore this email.""")


def notice_message(name: str, what: str) -> tuple:
    return "Security change on your account", _sign(f"""
Hello {name},

{what}

If this wasn't you, reset your password now at {settings.APP_URL}/forgot-password and tell the owner of your account.""")
