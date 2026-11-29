import smtplib
import ssl
from email.message import EmailMessage
from app.core.config import settings
from app.core.logging import logger


def send_invitation_email(
    recipient_email: str,
    tenant_name: str,
    raw_token: str,
    role: str,
) -> None:
    """
    Sends an invitation email containing the frontend link to accept and set a password.
    Raises RuntimeError if SMTP is not configured or if email delivery fails.
    """
    if not settings.SMTP_HOST:
        raise RuntimeError(
            "SMTP email service is not configured. Please configure SMTP_HOST in your backend "
            "environment variables, or add the member directly using the manual Add Member action."
        )

    # Header values must be a single line.
    tenant_name = " ".join(tenant_name.split())
    accept_url = f"{settings.FRONTEND_URL.rstrip('/')}/accept-invitation?token={raw_token}"

    msg = EmailMessage()
    msg["Subject"] = f"You've been invited to join {tenant_name} on ShopSync"
    msg["From"] = settings.SMTP_FROM_EMAIL
    msg["To"] = recipient_email

    body_text = f"""Hello,

You have been invited to join the {tenant_name} workspace on ShopSync as a {role}.

Click the link below to accept your invitation and configure your account:
{accept_url}

This invitation link will expire in 48 hours.

If you did not expect this invitation, please disregard this email.

Best regards,
The ShopSync SaaS Team
"""
    msg.set_content(body_text)

    try:
        if settings.SMTP_PORT == 465:
            server = smtplib.SMTP_SSL(
                settings.SMTP_HOST,
                settings.SMTP_PORT,
                timeout=10,
                context=ssl.create_default_context(),
            )
        else:
            server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)

        with server:
            if settings.SMTP_PORT != 465 and settings.SMTP_USE_TLS:
                server.starttls(context=ssl.create_default_context())
            if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
            server.send_message(msg)
        logger.info("Invitation email delivered.")
    except Exception as exc:
        # Server responses can contain hostnames and account details: log, don't return.
        logger.error(f"Failed to deliver invitation email: {exc}")
        raise RuntimeError(
            "The invitation email could not be delivered. Check the SMTP configuration."
        ) from exc
