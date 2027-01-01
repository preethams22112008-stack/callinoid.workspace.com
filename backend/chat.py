from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import config
from backend.auth import get_current_user, log_activity
from backend.database import SessionLocal, get_db
from backend.models import ChatMember, ChatMessage, ChatRoom, FileEntry, User
from backend.notifications import create_notification

router = APIRouter(prefix="/api/chat", tags=["Chat"])


class RoomManager:
    def __init__(self):
        self.rooms = {}  # type: Dict[int, List[tuple]]

    async def connect(self, room_id: int, user_id: int, ws: WebSocket):
        await ws.accept()
        self.rooms.setdefault(room_id, []).append((user_id, ws))

    def disconnect(self, room_id: int, ws: WebSocket):
        if room_id in self.rooms:
            self.rooms[room_id] = [(u, c) for (u, c) in self.rooms[room_id] if c is not ws]
            if not self.rooms[room_id]:
                del self.rooms[room_id]

    async def broadcast(self, room_id: int, data: dict):
        dead = []
        for _, ws in self.rooms.get(room_id, []):
            try:
                await ws.send_json(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(room_id, ws)


manager = RoomManager()


class RoomCreate(BaseModel):
    name: str
    room_type: str = "group"  # group | department | direct
    department_id: Optional[int] = None
    description: str = ""
    member_ids: List[int] = []


class RoomUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None


class MessageCreate(BaseModel):
    content: str = ""
    attachment_file_id: Optional[int] = None
    reply_to_id: Optional[int] = None
    is_important: bool = False


class MessageUpdate(BaseModel):
    content: str


def _ser_msg(db: Session, m: ChatMessage, read_by_count: int = 0) -> dict:
    reply_preview = None
    if m.reply_to_id:
        ref = db.query(ChatMessage).filter(ChatMessage.id == m.reply_to_id).first()
        if ref:
            reply_preview = {
                "id": ref.id,
                "sender_name": ref.sender.full_name if ref.sender else "Unknown",
                "content": "Message deleted" if ref.is_deleted else (ref.content or "")[:120],
            }
    return {
        "type": "message",
        "id": m.id,
        "room_id": m.room_id,
        "sender_id": m.sender_id,
        "sender_name": m.sender.full_name if m.sender else "Unknown",
        "sender_photo": m.sender.profile_photo if m.sender else "",
        "content": "" if m.is_deleted else m.content,
        "is_deleted": bool(m.is_deleted),
        "is_edited": bool(m.is_edited),
        "edited_at": m.edited_at.isoformat() if m.edited_at else None,
        "is_pinned": bool(m.is_pinned),
        "is_important": bool(m.is_important),
        "attachment_file_id": None if m.is_deleted else m.attachment_file_id,
        "attachment_name": (m.attachment.original_name if (m.attachment and not m.is_deleted) else None),
        "reply_to_id": m.reply_to_id,
        "reply_preview": reply_preview,
        "read_by_count": read_by_count,
        "created_at": m.created_at.isoformat() if m.created_at else "",
    }


def _notify_recipients_sms(db: Session, room: ChatRoom, sender: User, is_important: bool):
    """Send privacy-safe, rate-limited SMS alerts to recipients (never to sender)."""
    if room.room_type != "direct" and not is_important:
        return
    members = db.query(ChatMember).filter(ChatMember.room_id == room.id, ChatMember.user_id != sender.id).all()
    category = "direct_message" if room.room_type == "direct" else "group_message"
    title = "New Direct Message" if room.room_type == "direct" else "Important Team Message"
    summary = "You received a new message from {} on CALLINOID. Open chat to view.".format(sender.full_name)
    for mem in members:
        recipient = db.query(User).filter(User.id == mem.user_id, User.employment_status == "active").first()
        if recipient:
            create_notification(
                db,
                recipient,
                category,
                title,
                summary,
                dispatch_sms=True,
                sms_summary=summary,
            )


@router.get("/rooms")
def list_rooms(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memberships = db.query(ChatMember).filter(ChatMember.user_id == user.id).all()
    out = []
    for m in memberships:
        room = db.query(ChatRoom).filter(ChatRoom.id == m.room_id).first()
        if not room:
            continue
        last_msg = (
            db.query(ChatMessage)
            .filter(ChatMessage.room_id == room.id)
            .order_by(ChatMessage.created_at.desc())
            .first()
        )
        unread = (
            db.query(ChatMessage)
            .filter(
                ChatMessage.room_id == room.id,
                ChatMessage.created_at > m.last_read_at,
                ChatMessage.sender_id != user.id,
                ChatMessage.is_deleted == False,  # noqa: E712
            )
            .count()
        )
        display_name = room.name
        peer = None
        if room.room_type == "direct":
            other_mem = (
                db.query(ChatMember)
                .filter(ChatMember.room_id == room.id, ChatMember.user_id != user.id)
                .first()
            )
            if other_mem:
                other_user = db.query(User).filter(User.id == other_mem.user_id).first()
                if other_user:
                    display_name = other_user.full_name
                    peer = {
                        "id": other_user.id,
                        "full_name": other_user.full_name,
                        "designation": other_user.designation,
                        "profile_photo": other_user.profile_photo,
                        "is_online": bool(other_user.is_online),
                    }
        out.append({
            "id": room.id,
            "name": display_name,
            "raw_name": room.name,
            "room_type": room.room_type,
            "department_id": room.department_id,
            "description": room.description or "",
            "unread_count": unread,
            "peer": peer,
            "last_message": ("Message deleted" if (last_msg and last_msg.is_deleted) else (last_msg.content[:80] if last_msg else "")),
            "last_message_at": last_msg.created_at.isoformat() if (last_msg and last_msg.created_at) else "",
        })
    out.sort(key=lambda r: r["last_message_at"] or "", reverse=True)
    return out


@router.post("/dm/{peer_id}")
def open_or_create_dm(peer_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if peer_id == user.id:
        raise HTTPException(status_code=400, detail="Cannot start a direct message with yourself")
    peer = db.query(User).filter(User.id == peer_id, User.employment_status != "inactive").first()
    if not peer:
        raise HTTPException(status_code=404, detail="Colleague not found")

    # Find existing strict 2-person DM room
    my_rooms = db.query(ChatMember.room_id).filter(ChatMember.user_id == user.id).all()
    for (rid,) in my_rooms:
        room = db.query(ChatRoom).filter(ChatRoom.id == rid, ChatRoom.room_type == "direct").first()
        if not room:
            continue
        member_ids = {row[0] for row in db.query(ChatMember.user_id).filter(ChatMember.room_id == rid).all()}
        if member_ids == {user.id, peer.id}:
            return {"id": room.id, "name": peer.full_name, "room_type": "direct"}

    room = ChatRoom(name="DM:{}:{}".format(min(user.id, peer.id), max(user.id, peer.id)), room_type="direct", created_by_id=user.id)
    db.add(room)
    db.flush()
    db.add(ChatMember(room_id=room.id, user_id=user.id))
    db.add(ChatMember(room_id=room.id, user_id=peer.id))
    db.commit()
    db.refresh(room)
    return {"id": room.id, "name": peer.full_name, "room_type": "direct"}


@router.post("/rooms")
def create_room(payload: RoomCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    room = ChatRoom(
        name=payload.name.strip(),
        room_type=payload.room_type if payload.room_type in ("group", "department", "direct") else "group",
        department_id=payload.department_id,
        description=payload.description.strip(),
        created_by_id=user.id,
    )
    db.add(room)
    db.flush()
    ids = set(payload.member_ids)
    ids.add(user.id)
    if room.room_type == "department" and room.department_id:
        for u in db.query(User).filter(User.department_id == room.department_id, User.employment_status != "inactive").all():
            ids.add(u.id)
    for uid in ids:
        if db.query(User).filter(User.id == uid).first():
            db.add(ChatMember(room_id=room.id, user_id=uid))
    db.commit()
    db.refresh(room)
    log_activity(db, user.email, "chat.room_create", room.name)
    return {"id": room.id, "name": room.name, "room_type": room.room_type, "unread_count": 0}


@router.put("/rooms/{room_id}")
def update_room(room_id: int, payload: RoomUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mem = db.query(ChatMember).filter(ChatMember.room_id == room_id, ChatMember.user_id == user.id).first()
    if not mem and user.role != "admin":
        raise HTTPException(status_code=403, detail="Not permitted")
    room = db.query(ChatRoom).filter(ChatRoom.id == room_id).first()
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    if payload.name is not None and payload.name.strip():
        room.name = payload.name.strip()
    if payload.description is not None:
        room.description = payload.description.strip()
    db.commit()
    return {"id": room.id, "name": room.name, "description": room.description}


@router.get("/rooms/{room_id}/info")
def get_room_info(room_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mem = db.query(ChatMember).filter(ChatMember.room_id == room_id, ChatMember.user_id == user.id).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not a member of this conversation")
    room = db.query(ChatRoom).filter(ChatRoom.id == room_id).first()
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    member_rows = db.query(ChatMember).filter(ChatMember.room_id == room_id).all()
    members = []
    for mr in member_rows:
        u = db.query(User).filter(User.id == mr.user_id).first()
        if u:
            members.append({
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "designation": u.designation,
                "role": u.role,
                "profile_photo": u.profile_photo,
                "is_online": bool(u.is_online),
            })

    pinned = (
        db.query(ChatMessage)
        .filter(ChatMessage.room_id == room_id, ChatMessage.is_pinned == True, ChatMessage.is_deleted == False)  # noqa: E712
        .order_by(ChatMessage.created_at.desc())
        .all()
    )
    file_ids = [
        m.attachment_file_id for m in db.query(ChatMessage)
        .filter(ChatMessage.room_id == room_id, ChatMessage.attachment_file_id.isnot(None), ChatMessage.is_deleted == False)  # noqa: E712
        .all()
    ]
    shared_files = []
    if file_ids:
        for f in db.query(FileEntry).filter(FileEntry.id.in_(file_ids)).all():
            shared_files.append({
                "id": f.id,
                "original_name": f.original_name,
                "size_bytes": f.size_bytes,
                "created_at": f.created_at.isoformat() if f.created_at else "",
            })

    return {
        "id": room.id,
        "name": room.name,
        "room_type": room.room_type,
        "description": room.description or "",
        "members": members,
        "pinned_messages": [_ser_msg(db, p) for p in pinned],
        "shared_files": shared_files,
    }


@router.get("/rooms/{room_id}/messages")
def get_messages(
    room_id: int,
    q: str = Query(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = db.query(ChatMember).filter(ChatMember.room_id == room_id, ChatMember.user_id == user.id).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not a member of this conversation")
    mem.last_read_at = datetime.now(timezone.utc)
    db.commit()

    query = db.query(ChatMessage).filter(ChatMessage.room_id == room_id)
    if q.strip():
        query = query.filter(ChatMessage.content.ilike("%{}%".format(q.strip())), ChatMessage.is_deleted == False)  # noqa: E712
    msgs = query.order_by(ChatMessage.created_at.asc()).limit(150).all()

    other_reads = [
        r.last_read_at for r in db.query(ChatMember)
        .filter(ChatMember.room_id == room_id, ChatMember.user_id != user.id)
        .all()
        if r.last_read_at
    ]

    out = []
    for m in msgs:
        rb = 0
        if m.sender_id == user.id and m.created_at:
            m_ts = m.created_at.replace(tzinfo=timezone.utc) if m.created_at.tzinfo is None else m.created_at
            for rts in other_reads:
                r_ts = rts.replace(tzinfo=timezone.utc) if rts.tzinfo is None else rts
                if r_ts >= m_ts:
                    rb += 1
        out.append(_ser_msg(db, m, read_by_count=rb))
    return out


@router.post("/rooms/{room_id}/messages")
async def send_message(
    room_id: int,
    payload: MessageCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = db.query(ChatMember).filter(ChatMember.room_id == room_id, ChatMember.user_id == user.id).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not a member of this conversation")
    if not payload.content.strip() and not payload.attachment_file_id:
        raise HTTPException(status_code=400, detail="Message text or attachment required")
    room = db.query(ChatRoom).filter(ChatRoom.id == room_id).first()
    msg = ChatMessage(
        room_id=room_id,
        sender_id=user.id,
        content=payload.content.strip(),
        attachment_file_id=payload.attachment_file_id,
        reply_to_id=payload.reply_to_id,
        is_important=bool(payload.is_important),
    )
    db.add(msg)
    mem.last_read_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(msg)
    data = _ser_msg(db, msg)
    await manager.broadcast(room_id, data)
    if room:
        _notify_recipients_sms(db, room, user, msg.is_important)
    return data


@router.put("/messages/{msg_id}")
async def edit_message(
    msg_id: int,
    payload: MessageUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(ChatMessage).filter(ChatMessage.id == msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.sender_id != user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")
    if msg.is_deleted:
        raise HTTPException(status_code=400, detail="Cannot edit a deleted message")
    text = payload.content.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    msg.content = text
    msg.is_edited = True
    msg.edited_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(msg)
    data = _ser_msg(db, msg)
    data["type"] = "edit"
    await manager.broadcast(msg.room_id, data)
    return data


@router.delete("/messages/{msg_id}")
async def delete_message(
    msg_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(ChatMessage).filter(ChatMessage.id == msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.sender_id != user.id and user.role != "admin":
        raise HTTPException(status_code=403, detail="Not permitted to delete this message")
    msg.is_deleted = True
    msg.content = ""
    msg.is_pinned = False
    db.commit()
    await manager.broadcast(msg.room_id, {"type": "delete", "id": msg.id, "room_id": msg.room_id})
    return {"deleted": msg.id}


@router.post("/messages/{msg_id}/pin")
async def toggle_pin_message(
    msg_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(ChatMessage).filter(ChatMessage.id == msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    mem = db.query(ChatMember).filter(ChatMember.room_id == msg.room_id, ChatMember.user_id == user.id).first()
    if not mem and user.role != "admin":
        raise HTTPException(status_code=403, detail="Not a member of this conversation")
    msg.is_pinned = not bool(msg.is_pinned)
    db.commit()
    await manager.broadcast(msg.room_id, {"type": "pin", "id": msg.id, "room_id": msg.room_id, "is_pinned": msg.is_pinned})
    return {"id": msg.id, "is_pinned": msg.is_pinned}


@router.websocket("/ws/{room_id}")
async def ws_chat(ws: WebSocket, room_id: int, token: str = Query(...)):
    try:
        payload = jwt.decode(token, config.SECRET_KEY, algorithms=[config.ALGORITHM])
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        await ws.close(code=4001)
        return

    db = SessionLocal()
    try:
        mem = db.query(ChatMember).filter(ChatMember.room_id == room_id, ChatMember.user_id == user_id).first()
        user = db.query(User).filter(User.id == user_id).first()
        if not mem or not user:
            await ws.close(code=4003)
            return
        user.is_online = True
        db.commit()
        await manager.connect(room_id, user_id, ws)
        while True:
            incoming = await ws.receive_json()
            ev_type = incoming.get("type", "message")
            if ev_type == "typing":
                await manager.broadcast(room_id, {
                    "type": "typing",
                    "room_id": room_id,
                    "user_id": user_id,
                    "user_name": user.full_name,
                })
                continue
            if ev_type == "read":
                mem.last_read_at = datetime.now(timezone.utc)
                db.commit()
                await manager.broadcast(room_id, {"type": "read", "room_id": room_id, "user_id": user_id})
                continue
            text = str(incoming.get("content", "")).strip()
            att_id = incoming.get("attachment_file_id")
            reply_id = incoming.get("reply_to_id")
            important = bool(incoming.get("is_important", False))
            if not text and not att_id:
                continue
            msg = ChatMessage(
                room_id=room_id,
                sender_id=user_id,
                content=text,
                attachment_file_id=att_id,
                reply_to_id=reply_id,
                is_important=important,
            )
            db.add(msg)
            mem.last_read_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(msg)
            await manager.broadcast(room_id, _ser_msg(db, msg))
            room = db.query(ChatRoom).filter(ChatRoom.id == room_id).first()
            if room:
                _notify_recipients_sms(db, room, user, important)
    except WebSocketDisconnect:
        manager.disconnect(room_id, ws)
    finally:
        db.close()
