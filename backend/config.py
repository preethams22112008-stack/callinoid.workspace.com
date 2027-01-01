import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

FRONTEND_DIR = BASE_DIR / "frontend"
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
EMPLOYEE_PHOTOS_DIR = DATA_DIR / "employee_photos"
WALLPAPERS_DIR = DATA_DIR / "wallpapers"
BACKUPS_DIR = DATA_DIR / "backups"
LOGS_DIR = BASE_DIR / "logs"
DB_PATH = DATA_DIR / "callinoid.db"

for _d in (UPLOADS_DIR, EMPLOYEE_PHOTOS_DIR, WALLPAPERS_DIR, BACKUPS_DIR, LOGS_DIR):
    _d.mkdir(parents=True, exist_ok=True)

APP_NAME = os.getenv("APP_NAME", "CALLINOID")
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))
COMPANY_DOMAIN = os.getenv("COMPANY_DOMAIN", "callinoid.com").strip().lower()

SECRET_KEY = os.getenv("SECRET_KEY", "")
if not SECRET_KEY or SECRET_KEY.startswith("REPLACE_WITH"):
    # Persist a generated secret locally so restarts keep sessions valid
    _secret_file = DATA_DIR / ".secret_key"
    if _secret_file.exists():
        SECRET_KEY = _secret_file.read_text(encoding="utf-8").strip()
    else:
        import secrets
        SECRET_KEY = secrets.token_hex(32)
        try:
            _secret_file.write_text(SECRET_KEY, encoding="utf-8")
        except OSError:
            pass

ALGORITHM = "HS256"
TOKEN_EXPIRE_MINUTES = int(os.getenv("TOKEN_EXPIRE_MINUTES", "720"))

MAX_UPLOAD_SIZE_MB = int(os.getenv("MAX_UPLOAD_SIZE_MB", "25"))
MAX_WALLPAPER_SIZE_MB = int(os.getenv("MAX_WALLPAPER_SIZE_MB", "5"))

SMS_PROVIDER = os.getenv("SMS_PROVIDER", "disabled").strip().lower()
SMS_TIMEOUT_SECONDS = int(os.getenv("SMS_TIMEOUT_SECONDS", "12"))
SMS_MAX_RETRIES = int(os.getenv("SMS_MAX_RETRIES", "2"))

MSG91_AUTH_KEY = os.getenv("MSG91_AUTH_KEY", "").strip()
MSG91_SENDER_ID = os.getenv("MSG91_SENDER_ID", "CALIND").strip()
MSG91_FLOW_URL = os.getenv("MSG91_FLOW_URL", "https://control.msg91.com/api/v5/flow/").strip()
MSG91_TEMPLATES = {
    "account_created": os.getenv("MSG91_TEMPLATE_ACCOUNT_CREATED", "").strip(),
    "account_activated": os.getenv("MSG91_TEMPLATE_ACCOUNT_ACTIVATED", "").strip(),
    "password_reset": os.getenv("MSG91_TEMPLATE_PASSWORD_RESET", "").strip(),
    "task_assigned": os.getenv("MSG91_TEMPLATE_TASK_ASSIGNED", "").strip(),
    "task_reminder": os.getenv("MSG91_TEMPLATE_TASK_REMINDER", "").strip(),
    "announcement": os.getenv("MSG91_TEMPLATE_ANNOUNCEMENT", "").strip(),
}

TWILIO_ACCOUNT_SID = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
TWILIO_AUTH_TOKEN = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
TWILIO_FROM_NUMBER = os.getenv("TWILIO_FROM_NUMBER", "").strip()

# Gmail SMTP Fallback Configuration (NEVER commit credentials!)
GMAIL_ADDRESS = os.getenv("GMAIL_ADDRESS", "founder.callinoid@gmail.com").strip()
GMAIL_APP_PASSWORD = os.getenv("GMAIL_APP_PASSWORD", "").strip()
GMAIL_SMTP_HOST = os.getenv("GMAIL_SMTP_HOST", "smtp.gmail.com").strip()
GMAIL_SMTP_PORT = int(os.getenv("GMAIL_SMTP_PORT", "465"))

# Brevo HTTPS Email API (port 443 — works on Render Free tier where SMTP ports are blocked!)
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()

# Dataset safety limits for 2 GB RAM hosting
MAX_DATASET_ROWS = int(os.getenv("MAX_DATASET_ROWS", "5000"))

ALLOWED_IP_PREFIXES = [
    p.strip() for p in os.getenv("ALLOWED_IP_PREFIXES", "").split(",") if p.strip()
]

# CORS origins for GitHub Pages frontend -> Render backend
CORS_ORIGINS = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()
]
