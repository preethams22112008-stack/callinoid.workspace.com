import csv
import io
import json
import logging
import os
import time
import uuid
from pathlib import Path
from typing import Optional

import psutil
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend import auth, chat, config, dataset_analyzer, employees, files, notifications, tasks
from backend.database import Base, SessionLocal, engine, ensure_sqlite_columns, get_db
from backend.models import (
    AccountTransaction,
    ActivityLog,
    DataUploadRecord,
    Department,
    FileEntry,
    Notification,
    Product,
    Report,
    SMSLog,
    Task,
    User,
    UserPreference,
)

START_TIME = time.time()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    handlers=[
        logging.FileHandler(str(config.LOGS_DIR / "callinoid.log"), encoding="utf-8"),
        logging.StreamHandler(),
    ],
)

DEFAULT_DEPARTMENTS = [
    ("Administration", "ADM", "Company leadership & server governance"),
    ("Engineering", "ENG", "Software & infrastructure"),
    ("Operations", "OPS", "Daily operations & logistics"),
    ("Analytics", "ANL", "Reports & product metrics"),
    ("Human Resources", "HR", "Employees & onboarding"),
]


def init_database():
    Base.metadata.create_all(bind=engine)
    ensure_sqlite_columns()
    db = SessionLocal()
    try:
        for name, code, desc in DEFAULT_DEPARTMENTS:
            if not db.query(Department).filter(Department.name == name).first():
                db.add(Department(name=name, code=code, description=desc))
        db.commit()
    finally:
        db.close()


init_database()

app = FastAPI(title="CALLINOID Server", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=("*" not in config.CORS_ORIGINS),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def lan_ip_filter(request: Request, call_next):
    if config.ALLOWED_IP_PREFIXES and request.client:
        ip = request.client.host
        if not any(ip.startswith(prefix) for prefix in config.ALLOWED_IP_PREFIXES):
            return JSONResponse(status_code=403, content={"detail": "Access denied from this network address"})
    return await call_next(request)


app.include_router(auth.router)
app.include_router(employees.router)
app.include_router(files.router)
app.include_router(tasks.router)
app.include_router(chat.router)
app.include_router(notifications.router)


# ── Reports (Employee Identification, Filtering & RBAC) ───────────────
@app.get("/api/reports")
def list_reports(
    search: str = Query(default=""),
    department: str = Query(default=""),
    category: str = Query(default=""),
    status: str = Query(default=""),
    report_date: str = Query(default=""),
    user: User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Report)
    if user.role != "admin":
        q = q.filter(Report.uploaded_by_id == user.id)
    if department.strip():
        q = q.filter(Report.department_name.ilike("%{}%".format(department.strip())))
    if category.strip():
        q = q.filter(Report.category.ilike("%{}%".format(category.strip())))
    if status.strip():
        q = q.filter(Report.status == status.strip())
    if report_date.strip():
        q = q.filter(Report.report_date == report_date.strip())
    rows = q.order_by(Report.created_at.desc()).limit(200).all()

    term = search.strip().lower()
    out = []
    for r in rows:
        emp_name = r.uploaded_by.full_name if r.uploaded_by else "Unknown"
        emp_code = r.uploaded_by.employee_id if r.uploaded_by else ""
        if term and term not in emp_name.lower() and term not in emp_code.lower() and term not in r.title.lower():
            continue
        out.append({
            "id": r.id,
            "title": r.title,
            "category": r.category,
            "department_name": r.department_name,
            "summary": r.summary,
            "status": r.status,
            "admin_remarks": r.admin_remarks or "",
            "file_id": r.file_id,
            "file_name": r.file.original_name if r.file else None,
            "uploaded_by_id": r.uploaded_by_id,
            "uploaded_by": emp_name,
            "employee_id": emp_code,
            "report_date": r.report_date,
            "created_at": r.created_at.isoformat() if r.created_at else "",
        })
    return out


@app.post("/api/reports")
async def create_report(
    title: str = Form(...),
    category: str = Form("General"),
    department_name: str = Form(""),
    summary: str = Form(""),
    report_date: str = Form(""),
    file: UploadFile = File(...),
    user: User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    saved = await files.upload_file(file=file, folder_id=None, is_shared=True, description="Report: " + title, user=user, db=db)
    rep = Report(
        title=title.strip(),
        category=category.strip(),
        department_name=department_name.strip() or (user.department.name if user.department else ""),
        summary=summary.strip(),
        status="submitted",
        file_id=saved["id"],
        uploaded_by_id=user.id,
        report_date=report_date.strip(),
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    auth.log_activity(db, user.email, "report.create", rep.title)
    return {"id": rep.id, "title": rep.title, "status": rep.status}


class ReportUpdate(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    department_name: Optional[str] = None
    summary: Optional[str] = None
    status: Optional[str] = None
    admin_remarks: Optional[str] = None


@app.put("/api/reports/{report_id}")
def update_report(report_id: int, payload: ReportUpdate, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    rep = db.query(Report).filter(Report.id == report_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found")
    if user.role != "admin" and rep.uploaded_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only owner or admin may edit report")
    for k, v in payload.dict(exclude_unset=True).items():
        if k in ("status", "admin_remarks") and user.role != "admin":
            continue
        setattr(rep, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    auth.log_activity(db, user.email, "report.update", rep.title)
    return {"id": rep.id, "title": rep.title, "status": rep.status, "admin_remarks": rep.admin_remarks or ""}


# ── Products ───────────────────────────────────────────────────────────
class ProductIn(BaseModel):
    sku: str
    name: str
    category: str = "General"
    unit_price: float = 0.0
    unit_cost: float = 0.0
    units_sold: int = 0
    quality_score: float = 95.0
    period: str = "2026-Q4"


@app.get("/api/products")
def list_products(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Product).order_by(Product.revenue.desc()).all()
    return [
        {
            "id": p.id,
            "sku": p.sku,
            "name": p.name,
            "category": p.category,
            "unit_price": p.unit_price,
            "unit_cost": p.unit_cost,
            "units_sold": p.units_sold,
            "revenue": round(p.revenue, 2),
            "margin": round(((p.unit_price - p.unit_cost) / p.unit_price) * 100, 1) if p.unit_price > 0 else 0.0,
            "quality_score": p.quality_score,
            "period": p.period,
        }
        for p in rows
    ]


@app.post("/api/products")
def create_product(payload: ProductIn, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    sku = payload.sku.strip().upper()
    if db.query(Product).filter(Product.sku == sku).first():
        raise HTTPException(status_code=400, detail="SKU already exists")
    p = Product(
        sku=sku,
        name=payload.name.strip(),
        category=payload.category.strip(),
        unit_price=payload.unit_price,
        unit_cost=payload.unit_cost,
        units_sold=payload.units_sold,
        revenue=payload.unit_price * payload.units_sold,
        quality_score=payload.quality_score,
        period=payload.period.strip(),
        created_by_id=user.id,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    auth.log_activity(db, user.email, "product.create", p.sku)
    return {"id": p.id, "sku": p.sku, "revenue": p.revenue}


@app.put("/api/products/{product_id}")
def update_product(product_id: int, payload: ProductIn, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    p = db.query(Product).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    p.sku = payload.sku.strip().upper()
    p.name = payload.name.strip()
    p.category = payload.category.strip()
    p.unit_price = payload.unit_price
    p.unit_cost = payload.unit_cost
    p.units_sold = payload.units_sold
    p.revenue = payload.unit_price * payload.units_sold
    p.quality_score = payload.quality_score
    p.period = payload.period.strip()
    db.commit()
    auth.log_activity(db, user.email, "product.update", p.sku)
    return {"id": p.id, "sku": p.sku, "revenue": p.revenue}


@app.delete("/api/products/{product_id}")
def delete_product(product_id: int, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    p = db.query(Product).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    db.delete(p)
    db.commit()
    return {"deleted": product_id}


# ── Structured Data Upload + Automatic Analysis & Chart Data ──────────
@app.get("/api/datasets")
def list_datasets(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    rows = db.query(DataUploadRecord).order_by(DataUploadRecord.created_at.desc()).limit(50).all()
    return [
        {
            "id": d.id,
            "dataset_name": d.dataset_name,
            "file_type": d.file_type,
            "row_count": d.row_count,
            "column_count": d.column_count,
            "validation_status": d.validation_status,
            "validation_notes": d.validation_notes,
            "preview": json.loads(d.preview_json or "[]"),
            "analysis": json.loads(d.analysis_json or "{}"),
            "uploaded_by": d.uploaded_by.full_name if d.uploaded_by else "System",
            "created_at": d.created_at.isoformat() if d.created_at else "",
        }
        for d in rows
    ]


@app.post("/api/datasets/upload")
async def upload_dataset(
    dataset_name: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    saved = await files.upload_file(file=file, folder_id=None, is_shared=True, description="Dataset: " + dataset_name, user=user, db=db)
    ext = saved["extension"]
    row_count = 0
    col_count = 0
    notes = ""
    status = "valid"
    preview = []
    analysis = {}

    if ext in (".csv", ".xlsx", ".xls"):
        full_path = config.UPLOADS_DIR / db.query(FileEntry).filter(FileEntry.id == saved["id"]).first().stored_name
        try:
            analysis = dataset_analyzer.analyze_dataset(full_path, ext)
            row_count = analysis["total_rows"]
            col_count = analysis["total_columns"]
            preview = analysis["preview"]
            if analysis.get("truncated"):
                notes = "Analyzed first {} rows (2 GB RAM safety limit).".format(analysis["max_rows_limit"])
            elif row_count == 0:
                status = "warning"
                notes = "File contains headers or zero data rows."
        except Exception as exc:
            status = "invalid"
            notes = str(exc)
    else:
        status = "invalid"
        notes = "Only CSV, XLS, and XLSX datasets are supported for automatic graph generation."

    rec = DataUploadRecord(
        dataset_name=dataset_name.strip(),
        file_type=ext.lstrip("."),
        row_count=row_count,
        column_count=col_count,
        validation_status=status,
        validation_notes=notes,
        preview_json=json.dumps(preview),
        analysis_json=json.dumps(analysis),
        file_id=saved["id"],
        uploaded_by_id=user.id,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"id": rec.id, "row_count": row_count, "column_count": col_count, "validation_status": status, "analysis": analysis}


# ── Money Flow / Accounting Ledger ────────────────────────────────────
class TransactionIn(BaseModel):
    tx_date: str
    tx_type: str  # income | expense
    category: str
    description: str = ""
    amount: float
    payment_method: str = "bank"
    reference_no: str = ""


def _ser_tx(t: AccountTransaction) -> dict:
    return {
        "id": t.id,
        "tx_date": t.tx_date,
        "tx_type": t.tx_type,
        "category": t.category,
        "description": t.description or "",
        "amount": round(float(t.amount or 0.0), 2),
        "payment_method": t.payment_method or "bank",
        "reference_no": t.reference_no or "",
        "created_by": t.created_by.full_name if t.created_by else "System",
        "created_at": t.created_at.isoformat() if t.created_at else "",
    }


@app.get("/api/accounting/summary")
def accounting_summary(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    rows = db.query(AccountTransaction).all()
    total_income = sum(float(r.amount or 0.0) for r in rows if r.tx_type == "income")
    total_expense = sum(float(r.amount or 0.0) for r in rows if r.tx_type == "expense")
    by_cat = {}
    for r in rows:
        key = r.category or "General"
        bucket = by_cat.setdefault(key, {"category": key, "income": 0.0, "expense": 0.0})
        if r.tx_type == "income":
            bucket["income"] = round(bucket["income"] + float(r.amount or 0.0), 2)
        else:
            bucket["expense"] = round(bucket["expense"] + float(r.amount or 0.0), 2)
    return {
        "total_income": round(total_income, 2),
        "total_expense": round(total_expense, 2),
        "net_balance": round(total_income - total_expense, 2),
        "transaction_count": len(rows),
        "by_category": list(by_cat.values()),
    }


@app.get("/api/accounting/transactions")
def list_transactions(
    tx_type: str = Query(default=""),
    search: str = Query(default=""),
    user: User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(AccountTransaction)
    if tx_type in ("income", "expense"):
        q = q.filter(AccountTransaction.tx_type == tx_type)
    if search.strip():
        pat = "%{}%".format(search.strip())
        q = q.filter(
            (AccountTransaction.category.ilike(pat))
            | (AccountTransaction.description.ilike(pat))
            | (AccountTransaction.reference_no.ilike(pat))
        )
    rows = q.order_by(AccountTransaction.tx_date.desc(), AccountTransaction.id.desc()).limit(300).all()
    return [_ser_tx(r) for r in rows]


@app.post("/api/accounting/transactions")
def create_transaction(payload: TransactionIn, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    if payload.tx_type not in ("income", "expense"):
        raise HTTPException(status_code=400, detail="Transaction type must be 'income' or 'expense'")
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")
    tx = AccountTransaction(
        tx_date=payload.tx_date.strip(),
        tx_type=payload.tx_type,
        category=payload.category.strip() or "General",
        description=payload.description.strip(),
        amount=round(float(payload.amount), 2),
        payment_method=payload.payment_method.strip() or "bank",
        reference_no=payload.reference_no.strip(),
        created_by_id=user.id,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    auth.log_activity(db, user.email, "accounting.create", "{} {} ₹{}".format(tx.tx_type, tx.category, tx.amount))
    return _ser_tx(tx)


@app.put("/api/accounting/transactions/{tx_id}")
def update_transaction(tx_id: int, payload: TransactionIn, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    tx = db.query(AccountTransaction).filter(AccountTransaction.id == tx_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if user.role != "admin" and tx.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only creator or admin may edit this transaction")
    if payload.tx_type not in ("income", "expense"):
        raise HTTPException(status_code=400, detail="Transaction type must be 'income' or 'expense'")
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")
    tx.tx_date = payload.tx_date.strip()
    tx.tx_type = payload.tx_type
    tx.category = payload.category.strip() or "General"
    tx.description = payload.description.strip()
    tx.amount = round(float(payload.amount), 2)
    tx.payment_method = payload.payment_method.strip() or "bank"
    tx.reference_no = payload.reference_no.strip()
    db.commit()
    db.refresh(tx)
    auth.log_activity(db, user.email, "accounting.update", "#{} {} ₹{}".format(tx.id, tx.tx_type, tx.amount))
    return _ser_tx(tx)


@app.delete("/api/accounting/transactions/{tx_id}")
def delete_transaction(tx_id: int, user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    tx = db.query(AccountTransaction).filter(AccountTransaction.id == tx_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if user.role != "admin" and tx.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only creator or admin may delete this transaction")
    db.delete(tx)
    db.commit()
    auth.log_activity(db, user.email, "accounting.delete", "#{}".format(tx_id))
    return {"deleted": tx_id}


@app.get("/api/accounting/export/csv")
def export_transactions_csv(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    rows = db.query(AccountTransaction).order_by(AccountTransaction.tx_date.desc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "date", "type", "category", "description", "amount", "payment_method", "reference_no", "recorded_by"])
    for r in rows:
        writer.writerow([
            r.id, r.tx_date, r.tx_type, r.category, r.description,
            r.amount, r.payment_method, r.reference_no,
            r.created_by.full_name if r.created_by else "System",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=callinoid_money_flow.csv"},
    )


# ── Custom Wallpaper Upload ────────────────────────────────────────────
@app.post("/api/wallpapers/upload")
async def upload_wallpaper(
    file: UploadFile = File(...),
    user: User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp", ".svg"):
        raise HTTPException(status_code=400, detail="Only JPG, PNG, WebP, or SVG wallpapers allowed")
    content = await file.read()
    if len(content) > config.MAX_WALLPAPER_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Wallpaper exceeds {} MB limit".format(config.MAX_WALLPAPER_SIZE_MB))
    name = "{}{}".format(uuid.uuid4().hex, ext)
    (config.WALLPAPERS_DIR / name).write_bytes(content)
    url = "/media/wallpapers/" + name
    pref = auth.ensure_preferences(db, user)
    pref.wallpaper_url = url
    db.commit()
    return {"wallpaper_url": url}


# ── Analytics & Server Monitoring ──────────────────────────────────────
@app.get("/api/dashboard/summary")
def dashboard_summary(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    total_files = db.query(FileEntry).count()
    total_storage = int(db.query(func.coalesce(func.sum(FileEntry.size_bytes), 0)).scalar() or 0)
    unread_notif = db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read == False).count()  # noqa: E712
    total_reports = db.query(Report).count()
    total_revenue = float(db.query(func.coalesce(func.sum(Product.revenue), 0.0)).scalar() or 0.0)

    task_q = db.query(Task) if user.role == "admin" else db.query(Task).filter(Task.assigned_to_id == user.id)
    all_tasks = task_q.all()

    data = {
        "total_files": total_files,
        "total_storage_bytes": total_storage,
        "unread_notifications": unread_notif,
        "total_reports": total_reports,
        "total_revenue": round(total_revenue, 2),
        "tasks_total": len(all_tasks),
        "tasks_pending": sum(1 for t in all_tasks if t.status == "pending"),
        "tasks_in_progress": sum(1 for t in all_tasks if t.status == "in_progress"),
        "tasks_completed": sum(1 for t in all_tasks if t.status == "completed"),
    }
    if user.role == "admin":
        data["total_employees"] = db.query(User).count()
        data["active_employees"] = db.query(User).filter(User.employment_status == "active").count()
        data["sms_sent"] = db.query(SMSLog).filter(SMSLog.status == "sent").count()
        data["sms_failed"] = db.query(SMSLog).filter(SMSLog.status == "failed").count()
        logs = db.query(ActivityLog).order_by(ActivityLog.created_at.desc()).limit(12).all()
        data["recent_activity"] = [
            {
                "actor": a.actor_email,
                "action": a.action,
                "details": a.details,
                "created_at": a.created_at.isoformat() if a.created_at else "",
            }
            for a in logs
        ]
    return data


@app.get("/api/server/status")
def server_status(admin: User = Depends(auth.require_admin), db: Session = Depends(get_db)):
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage(str(config.BASE_DIR))
    db_size = config.DB_PATH.stat().st_size if config.DB_PATH.exists() else 0
    return {
        "status": "online",
        "cpu_percent": psutil.cpu_percent(interval=0.1),
        "ram_percent": mem.percent,
        "ram_used_mb": round(mem.used / (1024 * 1024), 1),
        "ram_total_mb": round(mem.total / (1024 * 1024), 1),
        "disk_free_gb": round(disk.free / (1024 ** 3), 2),
        "disk_total_gb": round(disk.total / (1024 ** 3), 2),
        "database_size_kb": round(db_size / 1024, 1),
        "total_uploaded_files": db.query(FileEntry).count(),
        "uptime_seconds": int(time.time() - START_TIME),
        "sms_provider": config.SMS_PROVIDER,
    }


@app.get("/health")
def health():
    return {"status": "ok", "app": config.APP_NAME}


# ── Static Media & Frontend ────────────────────────────────────────────
app.mount("/media/photos", StaticFiles(directory=str(config.EMPLOYEE_PHOTOS_DIR)), name="photos")
app.mount("/media/wallpapers", StaticFiles(directory=str(config.WALLPAPERS_DIR)), name="wallpapers")
app.mount("/css", StaticFiles(directory=str(config.FRONTEND_DIR / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(config.FRONTEND_DIR / "js")), name="js")
app.mount("/assets", StaticFiles(directory=str(config.FRONTEND_DIR / "assets")), name="assets")


@app.get("/")
def serve_root():
    return FileResponse(str(config.FRONTEND_DIR / "index.html"))


@app.get("/login.html")
def serve_login():
    return FileResponse(str(config.FRONTEND_DIR / "login.html"))


@app.get("/index.html")
def serve_index():
    return FileResponse(str(config.FRONTEND_DIR / "index.html"))


@app.get("/favicon.ico")
def serve_favicon():
    return FileResponse(str(config.FRONTEND_DIR / "assets" / "icons" / "callinoid-icon.png"), media_type="image/png")
