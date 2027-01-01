import csv
import io
import re
import secrets
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend import config
from backend.auth import (
    create_account_token,
    get_current_user,
    hash_password,
    log_activity,
    require_admin,
    serialize_user,
)
from backend.database import get_db
from backend.email_service import is_valid_email, send_email
from backend.models import ChatMember, ChatRoom, Department, User, UserPreference
from backend.notifications import create_notification
from backend.sms import send_sms

router = APIRouter(prefix="/api", tags=["Employees"])


def _gen_employee_id(db: Session) -> str:
    n = db.query(User).count() + 1
    while db.query(User).filter(User.employee_id == "CAL-{:04d}".format(n)).first():
        n += 1
    return "CAL-{:04d}".format(n)


def _gen_email(db: Session, full_name: str) -> str:
    clean = re.sub(r"[^a-zA-Z\s]", "", full_name).strip().lower()
    parts = [p for p in clean.split() if p]
    base = ".".join([parts[0], parts[-1]]) if len(parts) >= 2 else (parts[0] if parts else "staff")
    cand = "{}@{}".format(base, config.COMPANY_DOMAIN)
    idx = 1
    while db.query(User).filter(User.email == cand).first():
        idx += 1
        cand = "{}{}@{}".format(base, idx, config.COMPANY_DOMAIN)
    return cand


class DeptCreate(BaseModel):
    name: str
    code: str
    description: str = ""


class EmployeeCreate(BaseModel):
    full_name: str
    mobile_number: str = ""
    personal_email: str = ""
    email: Optional[str] = None
    password: Optional[str] = None
    role: str = "employee"
    department_id: Optional[int] = None
    designation: str = "Associate"
    joining_date: str = ""
    reporting_manager: str = ""
    college_department: str = ""
    college_reg_no: str = ""
    dob: str = ""
    skills_certifications: str = ""
    gender: str = ""
    blood_group: str = ""
    address: str = ""
    salary: str = ""
    performance: str = ""
    employment_status: str = "active"
    send_sms: bool = False


class EmployeeUpdate(BaseModel):
    full_name: Optional[str] = None
    mobile_number: Optional[str] = None
    personal_email: Optional[str] = None
    role: Optional[str] = None
    department_id: Optional[int] = None
    designation: Optional[str] = None
    joining_date: Optional[str] = None
    reporting_manager: Optional[str] = None
    college_department: Optional[str] = None
    college_reg_no: Optional[str] = None
    dob: Optional[str] = None
    skills_certifications: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    address: Optional[str] = None
    salary: Optional[str] = None
    performance: Optional[str] = None
    employment_status: Optional[str] = None


@router.get("/departments")
def list_departments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Department).order_by(Department.name.asc()).all()
    return [
        {"id": d.id, "name": d.name, "code": d.code, "description": d.description}
        for d in rows
    ]


@router.post("/departments")
def create_department(payload: DeptCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if db.query(Department).filter(Department.name == payload.name.strip()).first():
        raise HTTPException(status_code=400, detail="Department already exists")
    d = Department(name=payload.name.strip(), code=payload.code.strip().upper(), description=payload.description.strip())
    db.add(d)
    db.commit()
    db.refresh(d)
    log_activity(db, admin.email, "department.create", d.name)
    return {"id": d.id, "name": d.name, "code": d.code, "description": d.description}


@router.put("/departments/{dept_id}")
def update_department(dept_id: int, payload: DeptCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    d = db.query(Department).filter(Department.id == dept_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Department not found")
    d.name = payload.name.strip()
    d.code = payload.code.strip().upper()
    d.description = payload.description.strip()
    db.commit()
    log_activity(db, admin.email, "department.update", d.name)
    return {"id": d.id, "name": d.name, "code": d.code, "description": d.description}


@router.get("/employees")
def list_employees(
    search: str = Query(default=""),
    department_id: Optional[int] = Query(default=None),
    status: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(User)
    if user.role != "admin":
        q = q.filter(User.employment_status != "inactive")
    if department_id:
        q = q.filter(User.department_id == department_id)
    if status:
        q = q.filter(User.employment_status == status)
    if search.strip():
        pat = "%{}%".format(search.strip())
        q = q.filter(
            (User.full_name.ilike(pat))
            | (User.email.ilike(pat))
            | (User.employee_id.ilike(pat))
            | (User.designation.ilike(pat))
            | (User.college_reg_no.ilike(pat))
            | (User.college_department.ilike(pat))
        )
    total = q.count()
    items = (
        q.order_by(User.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    # Hide sensitive salary/performance/address fields from non-admin colleagues
    serialized = []
    for u in items:
        d = serialize_user(u)
        if user.role != "admin" and u.id != user.id:
            d["salary"] = ""
            d["performance"] = ""
            d["address"] = ""
        serialized.append(d)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": serialized,
    }


@router.post("/employees")
def create_employee(payload: EmployeeCreate, request: Request, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Creates employee in pending_activation state and emails a clickable activation link.
    Never sends passwords via email.
    """
    email = payload.email.strip().lower() if payload.email else _gen_email(db, payload.full_name)
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already exists")

    personal_email = (payload.personal_email or "").strip().lower()
    if personal_email:
        if not is_valid_email(personal_email):
            raise HTTPException(status_code=400, detail="Enter a valid personal email address")
        if db.query(User).filter(User.personal_email == personal_email).first():
            raise HTTPException(status_code=400, detail="An employee account already exists with this personal email address")

    # Concurrency-safe account creation with IntegrityError guard
    unusable_secret = secrets.token_urlsafe(32)
    emp = None
    for _ in range(3):
        emp = User(
            employee_id=_gen_employee_id(db),
            full_name=payload.full_name.strip(),
            email=email,
            personal_email=personal_email,
            mobile_number=payload.mobile_number.strip(),
            password_hash=hash_password(unusable_secret),
            role=payload.role if payload.role in ("admin", "employee") else "employee",
            department_id=payload.department_id,
            designation=payload.designation.strip() or "Associate",
            joining_date=payload.joining_date.strip(),
            reporting_manager=payload.reporting_manager.strip(),
            college_department=(payload.college_department or "").strip(),
            college_reg_no=(payload.college_reg_no or "").strip(),
            dob=(payload.dob or "").strip(),
            skills_certifications=(payload.skills_certifications or "").strip(),
            gender=(payload.gender or "").strip(),
            blood_group=(payload.blood_group or "").strip(),
            address=(payload.address or "").strip(),
            salary=(payload.salary or "").strip(),
            performance=(payload.performance or "").strip(),
            employment_status="pending_activation",
        )
        db.add(emp)
        try:
            db.flush()
            break
        except IntegrityError:
            db.rollback()
            if db.query(User).filter(User.email == email).first():
                raise HTTPException(status_code=409, detail="Duplicate company email detected")
            emp = None
    if emp is None:
        raise HTTPException(status_code=409, detail="Could not generate unique employee ID under concurrent load; retry.")

    db.add(UserPreference(user_id=emp.id))

    room = db.query(ChatRoom).filter(ChatRoom.name == "CALLINOID General").first()
    if room:
        db.add(ChatMember(room_id=room.id, user_id=emp.id))
    db.commit()
    db.refresh(emp)

    act_token = create_account_token(db, emp.id, "activate", hours=48)
    activation_path = "/login.html?activate=" + act_token
    base_url = str(request.base_url).rstrip("/")
    full_activation_url = base_url + activation_path

    email_status = "not_needed"
    if emp.personal_email:
        msg_body = (
            "Welcome to CALLINOID, {} ({})!\n"
            "Your Company Email: {}\n\n"
            "Click the link below to create your password and activate your account (valid for 48 hours):\n{}"
        ).format(emp.full_name, emp.employee_id, emp.email, full_activation_url)
        em = send_email(
            db, emp.personal_email, "account_created",
            "Activate Your CALLINOID Account", msg_body,
            recipient_name=emp.full_name,
            instructions="Activation URL: " + full_activation_url,
            user_id=emp.id,
        )
        email_status = em.status

    create_notification(
        db, emp, "account_created", "Welcome to CALLINOID",
        "Your account ({}) was created. Complete activation to set your password.".format(emp.employee_id),
        dispatch_sms=False,
    )
    log_activity(db, admin.email, "employee.create", "{} ({}) Email={}".format(emp.full_name, emp.employee_id, email_status))
    return {
        "employee": serialize_user(emp),
        "activation_token": act_token,
        "activation_link": activation_path,
        "email_status": email_status,
    }


@router.post("/employees/{emp_id}/reset-password")
def admin_initiate_password_reset(
    emp_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin initiates a secure password reset via email without viewing or setting the employee's password."""
    emp = db.query(User).filter(User.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    tok = create_account_token(db, emp.id, "reset", hours=24)
    to_addr = (emp.personal_email or "").strip() or emp.email
    em = send_email(
        db, to_addr, "password_reset",
        "Password Reset Initiated",
        "An administrator initiated a password reset for {}. Use token: {}".format(emp.email, tok),
        recipient_name=emp.full_name,
        instructions="Open /login.html?reset=" + tok + " to choose a new password.",
        user_id=emp.id,
    )
    log_activity(db, admin.email, "employee.reset_password", "{} Email={}".format(emp.employee_id, em.status))
    return {
        "reset_token": tok,
        "reset_link": "/login.html?reset=" + tok,
        "email_status": em.status,
    }


@router.put("/employees/{emp_id}")
def update_employee(
    emp_id: int,
    payload: EmployeeUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    emp = db.query(User).filter(User.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    was_inactive = emp.employment_status == "inactive"
    data = payload.dict(exclude_unset=True)
    for k, v in data.items():
        setattr(emp, k, v)
    db.commit()
    db.refresh(emp)
    if was_inactive and emp.employment_status == "active":
        create_notification(
            db, emp, "account_activated", "Account Activated",
            "Your CALLINOID account ({}) is now active.".format(emp.email),
            dispatch_sms=False,
        )
    log_activity(db, admin.email, "employee.update", emp.employee_id)
    return serialize_user(emp)


@router.delete("/employees/{emp_id}")
def delete_employee(emp_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if emp_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own administrator account")
    emp = db.query(User).filter(User.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    code = emp.employee_id
    db.delete(emp)
    db.commit()
    log_activity(db, admin.email, "employee.delete", code)
    return {"deleted": code}


@router.post("/employees/{emp_id}/photo")
async def upload_employee_photo(
    emp_id: int,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "admin" and user.id != emp_id:
        raise HTTPException(status_code=403, detail="Not permitted")
    emp = db.query(User).filter(User.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        raise HTTPException(status_code=400, detail="Only JPG, PNG, or WebP photos allowed")
    content = await file.read()
    if len(content) > 3 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Photo must be under 3 MB")
    name = "{}{}".format(uuid.uuid4().hex, ext)
    (config.EMPLOYEE_PHOTOS_DIR / name).write_bytes(content)
    emp.profile_photo = "/media/photos/" + name
    db.commit()
    return {"profile_photo": emp.profile_photo}


@router.get("/employees/export/csv")
def export_employees_csv(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.employee_id.asc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "employee_id", "full_name", "email", "personal_email", "mobile_number", "role",
        "department", "designation", "joining_date", "reporting_manager",
        "college_department", "college_reg_no", "dob",
        "skills_certifications", "gender", "blood_group", "address", "salary", "performance",
        "employment_status",
    ])
    for u in users:
        writer.writerow([
            u.employee_id, u.full_name, u.email, u.personal_email or "", u.mobile_number, u.role,
            u.department.name if u.department else "", u.designation,
            u.joining_date, u.reporting_manager,
            u.college_department or "", u.college_reg_no or "", u.dob or "",
            u.skills_certifications or "", u.gender or "", u.blood_group or "",
            u.address or "", u.salary or "", u.performance or "",
            u.employment_status,
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=callinoid_employees.csv"},
    )


@router.post("/employees/import/csv")
async def import_employees_csv(
    file: UploadFile = File(...),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    text = raw.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    created = 0
    skipped = 0
    for row in reader:
        full_name = (row.get("full_name") or "").strip()
        if not full_name:
            skipped += 1
            continue
        email = (row.get("email") or "").strip().lower() or _gen_email(db, full_name)
        if db.query(User).filter(User.email == email).first():
            skipped += 1
            continue
        dept_name = (row.get("department") or "").strip()
        dept = db.query(Department).filter(Department.name.ilike(dept_name)).first() if dept_name else None
        temp_pw = secrets.token_urlsafe(9)
        emp = User(
            employee_id=_gen_employee_id(db),
            full_name=full_name,
            email=email,
            mobile_number=(row.get("mobile_number") or "").strip(),
            password_hash=hash_password(temp_pw),
            role="employee",
            department_id=dept.id if dept else None,
            designation=(row.get("designation") or "Associate").strip(),
            joining_date=(row.get("joining_date") or "").strip(),
            reporting_manager=(row.get("reporting_manager") or "").strip(),
            employment_status=(row.get("employment_status") or "active").strip(),
        )
        db.add(emp)
        db.flush()
        db.add(UserPreference(user_id=emp.id))
        created += 1
    db.commit()
    log_activity(db, admin.email, "employee.import_csv", "created={} skipped={}".format(created, skipped))
    return {"created": created, "skipped": skipped}
