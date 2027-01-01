from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from backend.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False, index=True)
    code = Column(String(20), unique=True, nullable=False)
    description = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(String(32), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False, index=True)
    email = Column(String(200), unique=True, nullable=False, index=True)
    personal_email = Column(String(200), default="")
    mobile_number = Column(String(25), default="")
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="employee")  # admin | employee
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    designation = Column(String(120), default="Associate")
    joining_date = Column(String(20), default="")
    reporting_manager = Column(String(150), default="")
    college_department = Column(String(150), default="")
    college_reg_no = Column(String(80), default="")
    dob = Column(String(20), default="")
    skills_certifications = Column(Text, default="")
    gender = Column(String(30), default="")
    blood_group = Column(String(15), default="")
    address = Column(Text, default="")
    salary = Column(String(50), default="")
    performance = Column(Text, default="")
    employment_status = Column(String(30), default="active")  # active | inactive | on_leave
    profile_photo = Column(String(255), default="")
    is_online = Column(Boolean, default=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    department = relationship("Department")
    preferences = relationship("UserPreference", back_populates="user", uselist=False, cascade="all, delete-orphan")


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    theme = Column(String(40), default="batman")  # batman | liquid_glass | cyberpunk | minimal
    wallpaper_url = Column(String(300), default="assets/wallpapers/gotham.svg")
    bg_color = Column(String(30), default="#07080c")
    bg_position = Column(String(30), default="center")
    bg_brightness = Column(Integer, default=75)  # 20..120
    bg_blur = Column(Integer, default=0)  # 0..24 px
    overlay_enabled = Column(Boolean, default=True)
    low_performance_mode = Column(Boolean, default=False)
    sms_dm = Column(Boolean, default=True)
    sms_group = Column(Boolean, default=True)
    sms_announcement = Column(Boolean, default=True)
    sms_task = Column(Boolean, default=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="preferences")


class AccountToken(Base):
    """Secure hashed time-limited tokens for account activation & password reset (never stores raw secrets)."""
    __tablename__ = "account_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, nullable=False, index=True)
    purpose = Column(String(30), nullable=False)  # activate | reset
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class PasswordResetOTP(Base):
    __tablename__ = "password_reset_otps"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    otp_code = Column(String(10), nullable=False, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Folder(Base):
    __tablename__ = "folders"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_shared = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class FileEntry(Base):
    __tablename__ = "files"

    id = Column(Integer, primary_key=True, index=True)
    original_name = Column(String(255), nullable=False, index=True)
    stored_name = Column(String(255), unique=True, nullable=False)
    extension = Column(String(20), nullable=False, index=True)
    mime_type = Column(String(120), default="application/octet-stream")
    size_bytes = Column(Integer, nullable=False, default=0)
    category = Column(String(40), default="document", index=True)
    folder_id = Column(Integer, ForeignKey("folders.id", ondelete="SET NULL"), nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_shared = Column(Boolean, default=True)
    description = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    owner = relationship("User")
    folder = relationship("Folder")


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, default="")
    priority = Column(String(20), default="medium", index=True)  # low | medium | high | critical
    status = Column(String(20), default="pending", index=True)  # pending | in_progress | completed
    due_date = Column(String(20), default="")
    assigned_to_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    assigned_to = relationship("User", foreign_keys=[assigned_to_id])
    created_by = relationship("User", foreign_keys=[created_by_id])


class ChatRoom(Base):
    __tablename__ = "chat_rooms"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    room_type = Column(String(20), default="group")  # group | direct | department
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    description = Column(Text, default="")
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class ChatMember(Base):
    __tablename__ = "chat_members"

    id = Column(Integer, primary_key=True)
    room_id = Column(Integer, ForeignKey("chat_rooms.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    last_read_at = Column(DateTime(timezone=True), default=utcnow)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    room_id = Column(Integer, ForeignKey("chat_rooms.id", ondelete="CASCADE"), nullable=False, index=True)
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    content = Column(Text, default="")
    attachment_file_id = Column(Integer, ForeignKey("files.id", ondelete="SET NULL"), nullable=True)
    reply_to_id = Column(Integer, ForeignKey("chat_messages.id", ondelete="SET NULL"), nullable=True)
    is_edited = Column(Boolean, default=False)
    edited_at = Column(DateTime(timezone=True), nullable=True)
    is_deleted = Column(Boolean, default=False)
    is_pinned = Column(Boolean, default=False)
    is_important = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    sender = relationship("User")
    attachment = relationship("FileEntry")


class Announcement(Base):
    __tablename__ = "announcements"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    sms_sent_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    category = Column(String(80), default="General")
    department_name = Column(String(100), default="")
    summary = Column(Text, default="")
    status = Column(String(30), default="submitted")  # draft | submitted | reviewed | approved
    admin_remarks = Column(Text, default="")
    file_id = Column(Integer, ForeignKey("files.id", ondelete="SET NULL"), nullable=True)
    uploaded_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    report_date = Column(String(20), default="")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    file = relationship("FileEntry")
    uploaded_by = relationship("User")


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    sku = Column(String(60), unique=True, nullable=False, index=True)
    name = Column(String(180), nullable=False)
    category = Column(String(80), default="General")
    unit_price = Column(Float, default=0.0)
    unit_cost = Column(Float, default=0.0)
    units_sold = Column(Integer, default=0)
    revenue = Column(Float, default=0.0)
    quality_score = Column(Float, default=95.0)
    period = Column(String(30), default="")
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class DataUploadRecord(Base):
    __tablename__ = "data_uploads"

    id = Column(Integer, primary_key=True, index=True)
    dataset_name = Column(String(180), nullable=False)
    file_type = Column(String(20), nullable=False)
    row_count = Column(Integer, default=0)
    column_count = Column(Integer, default=0)
    validation_status = Column(String(30), default="valid")
    validation_notes = Column(Text, default="")
    preview_json = Column(Text, default="[]")
    analysis_json = Column(Text, default="{}")
    file_id = Column(Integer, ForeignKey("files.id", ondelete="SET NULL"), nullable=True)
    uploaded_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    uploaded_by = relationship("User")


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    category = Column(String(50), default="general")
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    is_read = Column(Boolean, default=False, index=True)
    sms_status = Column(String(30), default="disabled")
    email_status = Column(String(30), default="not_needed")
    delivery_channel = Column(String(30), default="in_app")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class EmailLog(Base):
    __tablename__ = "email_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    recipient_email = Column(String(200), nullable=False, index=True)
    event_type = Column(String(60), nullable=False)
    subject = Column(String(200), nullable=False)
    status = Column(String(30), default="skipped")  # sent | failed | skipped
    error_message = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class AccountTransaction(Base):
    """Company money flow ledger (income & expense tracking)."""
    __tablename__ = "account_transactions"

    id = Column(Integer, primary_key=True, index=True)
    tx_date = Column(String(20), nullable=False, index=True)
    tx_type = Column(String(20), nullable=False, index=True)  # income | expense
    category = Column(String(80), nullable=False, index=True)
    description = Column(Text, default="")
    amount = Column(Float, nullable=False, default=0.0)
    payment_method = Column(String(40), default="bank")  # bank | upi | cash | card
    reference_no = Column(String(80), default="")
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    created_by = relationship("User")


class SMSLog(Base):
    __tablename__ = "sms_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    mobile_number = Column(String(30), nullable=False, index=True)
    event_type = Column(String(50), nullable=False)
    title = Column(String(150), nullable=False)
    body = Column(Text, nullable=False)
    provider = Column(String(30), default="disabled")
    status = Column(String(30), default="skipped")  # sent | failed | skipped
    provider_response = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class ActivityLog(Base):
    __tablename__ = "activity_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_email = Column(String(200), default="system")
    action = Column(String(100), nullable=False, index=True)
    details = Column(Text, default="")
    ip_address = Column(String(60), default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)
