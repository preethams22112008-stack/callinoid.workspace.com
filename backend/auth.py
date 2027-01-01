import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import config
from backend.database import get_db
from backend.models import (
    AccountToken,
    ActivityLog,
    ChatMember,
    ChatRoom,
    Department,
    User,
    UserPreference,
)
from backend.email_service import is_valid_email, send_email
from backend.sms import send_sms

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def create_account_token(db: Session, user_id: int, purpose: str, hours: int = 48) -> str:
    """Create a secure, time-limited single-use token for activation or password reset."""
    raw = secrets.token_urlsafe(24)
    tok = AccountToken(
        user_id=user_id,
        token_hash=_hash_token(raw),
        purpose=purpose,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=hours),
        used=False,
    )
    db.add(tok)
    db.commit()
    return raw


def consume_account_token(db: Session, raw: str, purpose: str) -> User:
    rec = (
        db.query(AccountToken)
        .filter(
            AccountToken.token_hash == _hash_token(raw.strip()),
            AccountToken.purpose == purpose,
            AccountToken.used == False,  # noqa: E712
        )
        .first()
    )
    if not rec:
        raise HTTPException(status_code=400, detail="Invalid or already used token")
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Token has expired. Request a new one from your administrator.")
    user = db.query(User).filter(User.id == rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    rec.used = True
    return user


def create_token(user_id: int, role: str, email: str, remember: bool = False) -> str:
    minutes = config.TOKEN_EXPIRE_MINUTES * 14 if remember else config.TOKEN_EXPIRE_MINUTES
    exp = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    payload = {"sub": str(user_id), "role": role, "email": email, "exp": exp}
    return jwt.encode(payload, config.SECRET_KEY, algorithm=config.ALGORITHM)


def log_activity(db: Session, actor_email: str, action: str, details: str = "", ip: str = ""):
    db.add(ActivityLog(actor_email=actor_email, action=action, details=details, ip_address=ip))
    db.commit()


def ensure_preferences(db: Session, user: User) -> UserPreference:
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    if not pref:
        pref = UserPreference(user_id=user.id)
        db.add(pref)
        db.commit()
        db.refresh(pref)
    return pref


def serialize_user(user: User) -> dict:
    pref = user.preferences
    return {
        "id": user.id,
        "employee_id": user.employee_id,
        "full_name": user.full_name,
        "email": user.email,
        "personal_email": user.personal_email or "",
        "mobile_number": user.mobile_number,
        "role": user.role,
        "department_id": user.department_id,
        "department_name": user.department.name if user.department else "",
        "designation": user.designation,
        "joining_date": user.joining_date,
        "reporting_manager": user.reporting_manager,
        "college_department": user.college_department or "",
        "college_reg_no": user.college_reg_no or "",
        "dob": user.dob or "",
        "skills_certifications": user.skills_certifications or "",
        "gender": user.gender or "",
        "blood_group": user.blood_group or "",
        "address": user.address or "",
        "salary": user.salary or "",
        "performance": user.performance or "",
        "employment_status": user.employment_status,
        "profile_photo": user.profile_photo,
        "is_online": user.is_online,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "preferences": {
            "theme": pref.theme if pref else "batman",
            "wallpaper_url": pref.wallpaper_url if pref else "assets/wallpapers/gotham.svg",
            "bg_color": pref.bg_color if pref else "#07080c",
            "bg_position": pref.bg_position if pref else "center",
            "bg_brightness": pref.bg_brightness if pref else 75,
            "bg_blur": pref.bg_blur if pref else 0,
            "overlay_enabled": pref.overlay_enabled if pref else True,
            "low_performance_mode": pref.low_performance_mode if pref else False,
            "sms_dm": pref.sms_dm if (pref and pref.sms_dm is not None) else True,
            "sms_group": pref.sms_group if (pref and pref.sms_group is not None) else True,
            "sms_announcement": pref.sms_announcement if (pref and pref.sms_announcement is not None) else True,
            "sms_task": pref.sms_task if (pref and pref.sms_task is not None) else True,
        },
    }


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    try:
        payload = jwt.decode(credentials.credentials, config.SECRET_KEY, algorithms=[config.ALGORITHM])
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if user.employment_status == "inactive":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator access required")
    return user


class SetupRequest(BaseModel):
    full_name: str
    email: str
    mobile_number: str = ""
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str
    remember: bool = False


class ActivateRequest(BaseModel):
    token: str
    password: str
    confirm_password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    confirm_password: str


class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    mobile_number: Optional[str] = None
    personal_email: Optional[str] = None


class ForgotRequest(BaseModel):
    email: str


class ResetRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str


class PreferenceUpdate(BaseModel):
    theme: Optional[str] = None
    wallpaper_url: Optional[str] = None
    bg_color: Optional[str] = None
    bg_position: Optional[str] = None
    bg_brightness: Optional[int] = None
    bg_blur: Optional[int] = None
    overlay_enabled: Optional[bool] = None
    low_performance_mode: Optional[bool] = None
    sms_dm: Optional[bool] = None
    sms_group: Optional[bool] = None
    sms_announcement: Optional[bool] = None
    sms_task: Optional[bool] = None


@router.get("/setup-status")
def setup_status(db: Session = Depends(get_db)):
    has_admin = db.query(User).filter(User.role == "admin").count() > 0
    return {"needs_setup": not has_admin}


@router.post("/setup")
def initial_setup(payload: SetupRequest, request: Request, db: Session = Depends(get_db)):
    if db.query(User).filter(User.role == "admin").count() > 0:
        raise HTTPException(status_code=400, detail="Administrator account already configured")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    email = payload.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email address")

    dept = db.query(Department).filter(Department.name == "Administration").first()
    admin = User(
        employee_id="CAL-0001",
        full_name=payload.full_name.strip(),
        email=email,
        mobile_number=payload.mobile_number.strip(),
        password_hash=hash_password(payload.password),
        role="admin",
        department_id=dept.id if dept else None,
        designation="System Administrator",
        joining_date=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        employment_status="active",
        is_online=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(admin)
    db.flush()
    db.add(UserPreference(user_id=admin.id))

    room = db.query(ChatRoom).filter(ChatRoom.name == "CALLINOID General").first()
    if not room:
        room = ChatRoom(name="CALLINOID General", room_type="group", created_by_id=admin.id)
        db.add(room)
        db.flush()
    db.add(ChatMember(room_id=room.id, user_id=admin.id))
    db.commit()
    db.refresh(admin)

    log_activity(db, admin.email, "admin.initial_setup", "Created initial administrator", request.client.host if request.client else "")
    token = create_token(admin.id, admin.role, admin.email, remember=True)
    return {"access_token": token, "user": serialize_user(admin)}


@router.post("/activate")
def activate_account(payload: ActivateRequest, db: Session = Depends(get_db)):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    user = consume_account_token(db, payload.token, "activate")
    user.password_hash = hash_password(payload.password)
    user.employment_status = "active"
    db.commit()
    log_activity(db, user.email, "auth.account_activated", "Employee created password and activated account")
    return {"message": "Account activated! You can now sign in with your company email and new password.", "email": user.email}


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email ID or password")
    if user.employment_status == "pending_activation":
        raise HTTPException(status_code=403, detail="Account pending activation. Use your activation link to set your password first.")
    if user.employment_status == "inactive":
        raise HTTPException(status_code=403, detail="Account is deactivated. Contact administrator.")

    user.is_online = True
    user.last_login_at = datetime.now(timezone.utc)
    ensure_preferences(db, user)
    db.commit()
    db.refresh(user)

    log_activity(db, user.email, "auth.login", "Logged in as " + user.role, request.client.host if request.client else "")
    token = create_token(user.id, user.role, user.email, remember=payload.remember)
    return {"access_token": token, "user": serialize_user(user)}


@router.post("/logout")
def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.is_online = False
    db.commit()
    log_activity(db, user.email, "auth.logout", "Signed out")
    return {"message": "Signed out"}


@router.get("/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ensure_preferences(db, user)
    return serialize_user(user)


@router.put("/profile")
def update_own_profile(payload: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.full_name is not None and payload.full_name.strip():
        user.full_name = payload.full_name.strip()
    if payload.mobile_number is not None:
        user.mobile_number = payload.mobile_number.strip()
    if payload.personal_email is not None:
        pe = payload.personal_email.strip()
        if pe and not is_valid_email(pe):
            raise HTTPException(status_code=400, detail="Enter a valid personal email address")
        user.personal_email = pe
    db.commit()
    db.refresh(user)
    log_activity(db, user.email, "profile.update", "Updated personal profile")
    return serialize_user(user)


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="New passwords do not match")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    log_activity(db, user.email, "auth.change_password", "Changed password from account settings")
    return {"message": "Password changed successfully."}


@router.put("/preferences")
def update_preferences(
    payload: PreferenceUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = ensure_preferences(db, user)
    data = payload.dict(exclude_unset=True)
    for k, v in data.items():
        if k == "bg_brightness" and v is not None:
            v = max(20, min(130, int(v)))
        if k == "bg_blur" and v is not None:
            v = max(0, min(24, int(v)))
        setattr(pref, k, v)
    db.commit()
    db.refresh(pref)
    return serialize_user(user)["preferences"]


@router.post("/forgot-password")
def forgot_password(payload: ForgotRequest, db: Session = Depends(get_db)):
    """Generates a secure time-limited reset token and sends instructions via Gmail email."""
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if user and user.employment_status != "inactive":
        raw_token = create_account_token(db, user.id, "reset", hours=1)
        body = "Use your secure one-time token to reset your password (expires in 1 hour). Token: {}".format(raw_token)
        to_addr = (user.personal_email or "").strip() or user.email
        em = send_email(
            db,
            recipient_email=to_addr,
            event_type="password_reset",
            subject="Password Reset Request",
            body_text=body,
            recipient_name=user.full_name,
            instructions="Open /login.html?reset=" + raw_token + " to set a new password.",
            user_id=user.id,
        )
        log_activity(db, user.email, "auth.forgot_password", "Email={}".format(em.status))
        return {
            "message": "If the account exists, password reset instructions have been sent via email.",
            "email_status": em.status,
        }
    return {"message": "If the account exists, password reset instructions have been sent via email."}


@router.post("/reset-password")
def reset_password(payload: ResetRequest, db: Session = Depends(get_db)):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    user = consume_account_token(db, payload.token, "reset")
    user.password_hash = hash_password(payload.new_password)
    if user.employment_status == "pending_activation":
        user.employment_status = "active"
    db.commit()
    log_activity(db, user.email, "auth.password_reset", "Password reset via secure token")
    return {"message": "Password reset successfully. You may now sign in."}
