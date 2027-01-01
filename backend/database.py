from sqlalchemy import create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker
from backend import config

SQLALCHEMY_DATABASE_URL = "sqlite:///{}".format(config.DB_PATH.as_posix())

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False, "timeout": 30},
    pool_pre_ping=True,
)


@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    # WAL mode + busy_timeout keeps concurrent multi-user writes safe on SQLite
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA busy_timeout=30000")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_sqlite_columns():
    """Safe additive migrations for existing SQLite databases (preserves all records)."""
    additions = {
        "user_preferences": [
            ("sms_dm", "BOOLEAN DEFAULT 1"),
            ("sms_group", "BOOLEAN DEFAULT 1"),
            ("sms_announcement", "BOOLEAN DEFAULT 1"),
            ("sms_task", "BOOLEAN DEFAULT 1"),
        ],
        "chat_rooms": [
            ("department_id", "INTEGER"),
            ("description", "TEXT DEFAULT ''"),
        ],
        "chat_messages": [
            ("reply_to_id", "INTEGER"),
            ("is_edited", "BOOLEAN DEFAULT 0"),
            ("edited_at", "DATETIME"),
            ("is_deleted", "BOOLEAN DEFAULT 0"),
            ("is_pinned", "BOOLEAN DEFAULT 0"),
            ("is_important", "BOOLEAN DEFAULT 0"),
        ],
        "users": [
            ("personal_email", "TEXT DEFAULT ''"),
            ("college_department", "TEXT DEFAULT ''"),
            ("college_reg_no", "TEXT DEFAULT ''"),
            ("dob", "TEXT DEFAULT ''"),
            ("skills_certifications", "TEXT DEFAULT ''"),
            ("gender", "TEXT DEFAULT ''"),
            ("blood_group", "TEXT DEFAULT ''"),
            ("address", "TEXT DEFAULT ''"),
            ("salary", "TEXT DEFAULT ''"),
            ("performance", "TEXT DEFAULT ''"),
        ],
        "notifications": [
            ("email_status", "TEXT DEFAULT 'not_needed'"),
            ("delivery_channel", "TEXT DEFAULT 'in_app'"),
        ],
        "reports": [
            ("admin_remarks", "TEXT DEFAULT ''"),
        ],
        "data_uploads": [
            ("analysis_json", "TEXT DEFAULT '{}'"),
        ],
    }
    with engine.begin() as conn:
        for table, cols in additions.items():
            existing = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info({})".format(table)).fetchall()}
            if not existing:
                continue
            for col_name, col_def in cols:
                if col_name not in existing:
                    conn.exec_driver_sql("ALTER TABLE {} ADD COLUMN {} {}".format(table, col_name, col_def))

