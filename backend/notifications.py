from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.auth import ensure_preferences, get_current_user, log_activity, require_admin
from backend.database import get_db
from backend.email_service import send_email
from backend.models import Announcement, EmailLog, Notification, User

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


def _user_wants_sms(db: Session, user: User, category: str) -> bool:
    pref = ensure_preferences(db, user)
    mapping = {
        "direct_message": pref.sms_dm,
        "group_message": pref.sms_group,
        "announcement": pref.sms_announcement,
        "task_assigned": pref.sms_task,
        "task_reminder": pref.sms_task,
    }
    val = mapping.get(category, True)
    return True if val is None else bool(val)


def _alert_admins_both_failed(db: Session, target_user: User, category: str, title: str):
    """Never silently discard critical failed notifications — alert admins in-app."""
    admins = db.query(User).filter(User.role == "admin", User.employment_status == "active").all()
    for adm in admins:
        db.add(Notification(
            user_id=adm.id,
            category="admin_alert",
            title="Notification Delivery Failed",
            message="Both SMS and Email fallback failed for {} ({}) on event '{}' — {}.".format(
                target_user.full_name, target_user.employee_id, category, title
            ),
            sms_status="failed",
            email_status="failed",
            delivery_channel="in_app_alert",
        ))
    db.commit()


def create_notification(
    db: Session,
    user: User,
    category: str,
    title: str,
    message: str,
    dispatch_sms: bool = False,
    sms_summary: Optional[str] = None,
    mandatory: bool = False,
    instructions: str = "",
) -> Notification:
    """Mandatory notification delivery workflow:
    Priority 1: SMS (through configured gateway).
    Fallback 2: Gmail Email to user's personal_email if SMS fails (or is unavailable on mandatory events).
    Critical failure alert: Notify administrators if both fail.
    """
    # Duplicate notification prevention (same user + category + title within 20 seconds)
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=20)
    dup = (
        db.query(Notification)
        .filter(
            Notification.user_id == user.id,
            Notification.category == category,
            Notification.title == title,
            Notification.created_at >= cutoff,
        )
        .first()
    )
    if dup:
        return dup

    email_status = "not_needed"
    channel = "in_app"

    if dispatch_sms and _user_wants_sms(db, user, category):
        to_addr = (user.personal_email or "").strip() or user.email
        email_log = send_email(
            db,
            recipient_email=to_addr,
            event_type=category,
            subject=title,
            body_text=message,
            recipient_name=user.full_name,
            instructions=instructions or "Open CALLINOID to view full details.",
            user_id=user.id,
        )
        email_status = email_log.status
        channel = "email" if email_status == "sent" else ("email_failed" if mandatory else "in_app")
        if mandatory and email_status == "failed":
            _alert_admins_both_failed(db, user, category, title)

    notif = Notification(
        user_id=user.id,
        category=category,
        title=title,
        message=message,
        sms_status="removed",
        email_status=email_status,
        delivery_channel=channel,
    )
    db.add(notif)
    db.commit()
    db.refresh(notif)
    return notif


class AnnouncementPayload(BaseModel):
    title: str
    message: str
    department_id: Optional[int] = None
    send_sms: bool = False


class AnnouncementUpdate(BaseModel):
    title: Optional[str] = None
    message: Optional[str] = None


@router.get("")
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Notification)
        .filter(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(80)
        .all()
    )
    return [
        {
            "id": n.id,
            "category": n.category,
            "title": n.title,
            "message": n.message,
            "is_read": n.is_read,
            "sms_status": n.sms_status,
            "email_status": n.email_status or "not_needed",
            "delivery_channel": n.delivery_channel or "in_app",
            "created_at": n.created_at.isoformat() if n.created_at else "",
        }
        for n in rows
    ]


@router.post("/{notif_id}/read")
def mark_read(notif_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    return {"ok": True}


@router.post("/mark-all-read")
def mark_all_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read == False).update({"is_read": True})  # noqa: E712
    db.commit()
    return {"ok": True}


@router.get("/email-logs")
def email_logs(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    logs = db.query(EmailLog).order_by(EmailLog.created_at.desc()).limit(150).all()
    return [
        {
            "id": e.id,
            "recipient_email": e.recipient_email,
            "event_type": e.event_type,
            "subject": e.subject,
            "status": e.status,
            "error_message": e.error_message,
            "created_at": e.created_at.isoformat() if e.created_at else "",
        }
        for e in logs
    ]


@router.get("/announcements")
def list_announcements(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Announcement).order_by(Announcement.created_at.desc()).limit(50).all()
    return [
        {
            "id": a.id,
            "title": a.title,
            "message": a.message,
            "department_id": a.department_id,
            "sms_sent_count": a.sms_sent_count,
            "created_at": a.created_at.isoformat() if a.created_at else "",
            "updated_at": a.updated_at.isoformat() if a.updated_at else "",
        }
        for a in rows
    ]


@router.post("/announcements")
def broadcast_announcement(
    payload: AnnouncementPayload,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(User).filter(User.employment_status == "active")
    if payload.department_id:
        q = q.filter(User.department_id == payload.department_id)
    users = q.all()
    sent_sms = 0
    sent_email = 0
    for u in users:
        n = create_notification(
            db,
            u,
            "announcement",
            payload.title,
            payload.message,
            dispatch_sms=payload.send_sms,
            mandatory=payload.send_sms,
            sms_summary="New company announcement on CALLINOID: {}. Open portal to read.".format(payload.title[:60]),
        )
        if n.sms_status == "sent":
            sent_sms += 1
        if n.email_status == "sent":
            sent_email += 1
    ann = Announcement(
        title=payload.title.strip(),
        message=payload.message.strip(),
        department_id=payload.department_id,
        created_by_id=admin.id,
        sms_sent_count=sent_sms,
    )
    db.add(ann)
    db.commit()
    db.refresh(ann)
    log_activity(
        db,
        admin.email,
        "announcement.broadcast",
        "{} ({} users, {} SMS, {} email fallback)".format(payload.title, len(users), sent_sms, sent_email),
    )
    return {"id": ann.id, "recipients": len(users), "sms_sent": sent_sms, "email_fallback_sent": sent_email}


@router.put("/announcements/{ann_id}")
def edit_announcement(
    ann_id: int,
    payload: AnnouncementUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ann = db.query(Announcement).filter(Announcement.id == ann_id).first()
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    if payload.title is not None and payload.title.strip():
        ann.title = payload.title.strip()
    if payload.message is not None and payload.message.strip():
        ann.message = payload.message.strip()
    db.commit()
    log_activity(db, admin.email, "announcement.edit", ann.title)
    return {"id": ann.id, "title": ann.title, "message": ann.message}
