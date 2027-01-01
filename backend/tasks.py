from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.auth import get_current_user, log_activity
from backend.database import get_db
from backend.models import Task, User
from backend.notifications import create_notification

router = APIRouter(prefix="/api/tasks", tags=["Tasks"])


class TaskCreate(BaseModel):
    title: str
    description: str = ""
    priority: str = "medium"
    due_date: str = ""
    assigned_to_id: Optional[int] = None
    send_sms: bool = False


class TaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[str] = None
    status: Optional[str] = None
    due_date: Optional[str] = None


def _serialize(t: Task) -> dict:
    return {
        "id": t.id,
        "title": t.title,
        "description": t.description,
        "priority": t.priority,
        "status": t.status,
        "due_date": t.due_date,
        "assigned_to_id": t.assigned_to_id,
        "assigned_to_name": t.assigned_to.full_name if t.assigned_to else "Unassigned",
        "created_by_name": t.created_by.full_name if t.created_by else "System",
        "created_at": t.created_at.isoformat() if t.created_at else "",
    }


@router.get("")
def list_tasks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Task)
    if user.role != "admin":
        q = q.filter((Task.assigned_to_id == user.id) | (Task.created_by_id == user.id))
    rows = q.order_by(Task.created_at.desc()).limit(200).all()
    return [_serialize(t) for t in rows]


@router.post("")
def create_task(payload: TaskCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    assignee_id = payload.assigned_to_id or user.id
    assignee = db.query(User).filter(User.id == assignee_id).first()
    if not assignee:
        raise HTTPException(status_code=404, detail="Assignee not found")

    task = Task(
        title=payload.title.strip(),
        description=payload.description.strip(),
        priority=payload.priority if payload.priority in ("low", "medium", "high", "critical") else "medium",
        status="pending",
        due_date=payload.due_date.strip(),
        assigned_to_id=assignee.id,
        created_by_id=user.id,
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    create_notification(
        db,
        assignee,
        "task_assigned",
        "New Task Assigned",
        "{} (Priority: {}, Due: {})".format(task.title, task.priority.upper(), task.due_date or "TBD"),
        dispatch_sms=payload.send_sms,
    )
    log_activity(db, user.email, "task.create", task.title)
    return _serialize(task)


@router.put("/{task_id}")
def update_task(task_id: int, payload: TaskUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if user.role != "admin" and task.assigned_to_id != user.id and task.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    for k, v in payload.dict(exclude_unset=True).items():
        setattr(task, k, v)
    db.commit()
    db.refresh(task)
    log_activity(db, user.email, "task.update", "{} -> {}".format(task.title, task.status))
    return _serialize(task)


@router.delete("/{task_id}")
def delete_task(task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if user.role != "admin" and task.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only creator or admin may delete")
    title = task.title
    db.delete(task)
    db.commit()
    log_activity(db, user.email, "task.delete", title)
    return {"deleted": title}
