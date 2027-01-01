import html
import logging
import re
import requests
import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from sqlalchemy.orm import Session
from backend import config
from backend.models import EmailLog

logger = logging.getLogger("callinoid.email")

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")


def is_valid_email(addr: str) -> bool:
    return bool(addr and EMAIL_RE.match(addr.strip()))


def build_html_email(title: str, recipient_name: str, body_text: str, instructions: str = "") -> str:
    safe_title = html.escape(title)
    safe_name = html.escape(recipient_name or "Team Member")
    safe_body = html.escape(body_text).replace("\n", "<br/>")
    safe_inst = html.escape(instructions) if instructions else ""
    inst_block = (
        '<div style="margin-top:16px;padding:12px 14px;background:#0f172a;border-left:3px solid #f5c542;border-radius:6px;color:#e2e8f0;font-size:13px;">'
        + safe_inst
        + "</div>"
        if safe_inst
        else ""
    )
    return (
        '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#07080c;font-family:Segoe UI,Arial,sans-serif;color:#f3f4f6;">'
        '<div style="max-width:560px;margin:0 auto;background:#111520;border:1px solid #263042;border-radius:12px;overflow:hidden;">'
        '<div style="background:linear-gradient(135deg,#0b1220,#1a2235);padding:18px 24px;border-bottom:1px solid #263042;">'
        '<span style="font-size:18px;font-weight:800;letter-spacing:0.14em;color:#f5c542;">CALLINOID</span>'
        '<span style="font-size:11px;color:#9ca3af;margin-left:10px;text-transform:uppercase;letter-spacing:0.12em;">Company Notification</span>'
        '</div>'
        '<div style="padding:24px;">'
        '<h2 style="margin:0 0 12px;font-size:18px;color:#ffffff;">' + safe_title + '</h2>'
        '<p style="margin:0 0 12px;font-size:14px;color:#cbd5e1;">Hello <strong>' + safe_name + '</strong>,</p>'
        '<p style="margin:0;font-size:14px;line-height:1.6;color:#e2e8f0;">' + safe_body + '</p>'
        + inst_block
        + '<p style="margin:24px 0 0;font-size:12px;color:#94a3b8;border-top:1px solid #263042;padding-top:14px;">'
        'Regards,<br/><strong style="color:#e2e8f0;">CALLINOID Private Server</strong><br/>'
        'Sender: ' + html.escape(config.GMAIL_ADDRESS) +
        '</p></div></div></body></html>'
    )


def send_email(
    db: Session,
    recipient_email: str,
    event_type: str,
    subject: str,
    body_text: str,
    recipient_name: str = "",
    instructions: str = "",
    user_id: Optional[int] = None,
) -> EmailLog:
    """Sends a branded HTML email via Gmail SMTP when GMAIL_APP_PASSWORD is set.
    Never reports 'sent' unless the SMTP server accepts the message.
    """
    to_addr = (recipient_email or "").strip()
    log = EmailLog(
        user_id=user_id,
        recipient_email=to_addr or "missing",
        event_type=event_type,
        subject=subject,
        status="skipped",
        error_message="",
    )

    if not is_valid_email(to_addr):
        log.status = "skipped"
        log.error_message = "No valid personal email registered"
    elif config.BREVO_API_KEY:
        # Use Brevo HTTPS API (port 443 — works reliably on Render Free tier)
        html_body = build_html_email(subject, recipient_name, body_text, instructions)
        try:
            resp = requests.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={
                    "api-key": config.BREVO_API_KEY,
                    "content-type": "application/json",
                    "accept": "application/json",
                },
                json={
                    "sender": {"name": "CALLINOID", "email": config.GMAIL_ADDRESS},
                    "to": [{"email": to_addr, "name": recipient_name or to_addr}],
                    "subject": "[CALLINOID] " + subject,
                    "htmlContent": html_body,
                    "textContent": body_text,
                },
                timeout=15,
            )
            if 200 <= resp.status_code < 300:
                log.status = "sent"
                log.error_message = ""
            else:
                log.status = "failed"
                log.error_message = "Brevo HTTP {}: {}".format(resp.status_code, resp.text[:250])
        except Exception as exc:
            log.status = "failed"
            log.error_message = str(exc)[:400]
            logger.warning("Brevo API delivery failed for %s: %s", to_addr, exc)
    elif not config.GMAIL_ADDRESS or not config.GMAIL_APP_PASSWORD:
        log.status = "skipped"
        log.error_message = "GMAIL_APP_PASSWORD not configured in backend .env"
        logger.info("Email skipped (Gmail credentials not set): to=%s subject=%s", to_addr, subject)
    else:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = "[CALLINOID] " + subject
        msg["From"] = config.GMAIL_ADDRESS
        msg["To"] = to_addr
        msg.attach(MIMEText(body_text, "plain", "utf-8"))
        msg.attach(MIMEText(build_html_email(subject, recipient_name, body_text, instructions), "html", "utf-8"))
        try:
            ctx = ssl.create_default_context()
            with smtplib.SMTP_SSL(config.GMAIL_SMTP_HOST, config.GMAIL_SMTP_PORT, context=ctx, timeout=15) as server:
                server.login(config.GMAIL_ADDRESS, config.GMAIL_APP_PASSWORD)
                refused = server.sendmail(config.GMAIL_ADDRESS, [to_addr], msg.as_string())
            if refused:
                log.status = "failed"
                log.error_message = "Recipient refused: " + str(refused)[:250]
            else:
                log.status = "sent"
                log.error_message = ""
        except Exception as exc:
            log.status = "failed"
            log.error_message = str(exc)[:400]
            logger.warning("Gmail SMTP delivery failed for %s: %s", to_addr, exc)

    db.add(log)
    db.commit()
    db.refresh(log)
    return log
