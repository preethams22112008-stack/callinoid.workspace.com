import os
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import config
from backend.auth import get_current_user, log_activity
from backend.database import get_db
from backend.models import FileEntry, Folder, User

router = APIRouter(prefix="/api/files", tags=["Files"])

ALLOWED_EXTS = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv",
    ".jpg", ".jpeg", ".png", ".webp", ".txt",
}

CAT_MAP = {
    ".pdf": "pdf",
    ".doc": "document",
    ".docx": "document",
    ".txt": "document",
    ".xls": "spreadsheet",
    ".xlsx": "spreadsheet",
    ".csv": "dataset",
    ".jpg": "image",
    ".jpeg": "image",
    ".png": "image",
    ".webp": "image",
}


class FolderCreate(BaseModel):
    name: str
    is_shared: bool = True


class FileUpdate(BaseModel):
    original_name: Optional[str] = None
    description: Optional[str] = None
    is_shared: Optional[bool] = None
    folder_id: Optional[int] = None


def _serialize(f: FileEntry) -> dict:
    return {
        "id": f.id,
        "original_name": f.original_name,
        "extension": f.extension,
        "mime_type": f.mime_type,
        "size_bytes": f.size_bytes,
        "category": f.category,
        "folder_id": f.folder_id,
        "owner_id": f.owner_id,
        "owner_name": f.owner.full_name if f.owner else "System",
        "is_shared": f.is_shared,
        "description": f.description,
        "created_at": f.created_at.isoformat() if f.created_at else "",
    }


@router.get("/folders")
def list_folders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Folder)
    if user.role != "admin":
        q = q.filter((Folder.is_shared == True) | (Folder.owner_id == user.id))  # noqa: E712
    rows = q.order_by(Folder.name.asc()).all()
    return [{"id": f.id, "name": f.name, "is_shared": f.is_shared} for f in rows]


@router.post("/folders")
def create_folder(payload: FolderCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    folder = Folder(name=payload.name.strip(), owner_id=user.id, is_shared=payload.is_shared)
    db.add(folder)
    db.commit()
    db.refresh(folder)
    log_activity(db, user.email, "folder.create", folder.name)
    return {"id": folder.id, "name": folder.name, "is_shared": folder.is_shared}


@router.put("/folders/{folder_id}")
def rename_folder(folder_id: int, payload: FolderCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    folder = db.query(Folder).filter(Folder.id == folder_id).first()
    if not folder:
        raise HTTPException(status_code=404, detail="Folder not found")
    if user.role != "admin" and folder.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Only owner or admin may rename")
    folder.name = payload.name.strip()
    folder.is_shared = payload.is_shared
    db.commit()
    log_activity(db, user.email, "folder.rename", folder.name)
    return {"id": folder.id, "name": folder.name, "is_shared": folder.is_shared}


@router.get("")
def list_files(
    search: str = Query(default=""),
    category: str = Query(default=""),
    folder_id: Optional[int] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(FileEntry)
    if user.role != "admin":
        q = q.filter((FileEntry.is_shared == True) | (FileEntry.owner_id == user.id))  # noqa: E712
    if search.strip():
        pat = "%{}%".format(search.strip())
        q = q.filter((FileEntry.original_name.ilike(pat)) | (FileEntry.description.ilike(pat)))
    if category:
        q = q.filter(FileEntry.category == category.lower())
    if folder_id:
        q = q.filter(FileEntry.folder_id == folder_id)
    rows = q.order_by(FileEntry.created_at.desc()).limit(200).all()
    return [_serialize(r) for r in rows]


@router.post("/upload")
async def upload_file(
    file: UploadFile = File(...),
    folder_id: Optional[int] = Form(default=None),
    is_shared: bool = Form(default=True),
    description: str = Form(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig = os.path.basename(file.filename or "file")
    orig = "".join(c for c in orig if c.isalnum() or c in "._- ()").strip() or "file"
    ext = Path(orig).suffix.lower()
    if ext not in ALLOWED_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type '{}'. Allowed: {}".format(ext, ", ".join(sorted(ALLOWED_EXTS))),
        )
    content = await file.read()
    max_bytes = config.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail="File exceeds {} MB limit".format(config.MAX_UPLOAD_SIZE_MB))

    stored = "{}{}".format(uuid.uuid4().hex, ext)
    dest = config.UPLOADS_DIR / stored
    dest.write_bytes(content)

    entry = FileEntry(
        original_name=orig,
        stored_name=stored,
        extension=ext,
        mime_type=file.content_type or "application/octet-stream",
        size_bytes=len(content),
        category=CAT_MAP.get(ext, "document"),
        folder_id=folder_id,
        owner_id=user.id,
        is_shared=is_shared,
        description=description.strip(),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    log_activity(db, user.email, "file.upload", "{} ({} B)".format(orig, len(content)))
    return _serialize(entry)


@router.get("/{file_id}/download")
def download_file(file_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    entry = db.query(FileEntry).filter(FileEntry.id == file_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="File not found")
    if user.role != "admin" and not entry.is_shared and entry.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    path = config.UPLOADS_DIR / entry.stored_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="File missing on disk")
    # FileResponse streams files efficiently on low-RAM hardware
    return FileResponse(str(path), media_type=entry.mime_type, filename=entry.original_name)


@router.put("/{file_id}")
def update_file_metadata(file_id: int, payload: FileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    entry = db.query(FileEntry).filter(FileEntry.id == file_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="File not found")
    if user.role != "admin" and entry.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Only owner or admin may edit file metadata")
    if payload.original_name is not None and payload.original_name.strip():
        entry.original_name = os.path.basename(payload.original_name.strip())
    if payload.description is not None:
        entry.description = payload.description.strip()
    if payload.is_shared is not None:
        entry.is_shared = payload.is_shared
    if payload.folder_id is not None:
        entry.folder_id = payload.folder_id
    db.commit()
    db.refresh(entry)
    log_activity(db, user.email, "file.update", entry.original_name)
    return _serialize(entry)


@router.delete("/{file_id}")
def delete_file(file_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    entry = db.query(FileEntry).filter(FileEntry.id == file_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="File not found")
    if user.role != "admin" and entry.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Only owner or admin may delete")
    path = config.UPLOADS_DIR / entry.stored_name
    if path.exists():
        try:
            path.unlink()
        except OSError:
            pass
    name = entry.original_name
    db.delete(entry)
    db.commit()
    log_activity(db, user.email, "file.delete", name)
    return {"deleted": name}
