# CALLINOID — Self-Hosted Company Management System

A lightweight, self-hosted internal company platform designed to run smoothly on older hardware (including **Windows 7 laptops with 2 GB RAM**).

- **Frontend:** Pure HTML5, CSS3, and Vanilla JavaScript (zero Node.js build required on the server)
- **Backend:** Python + FastAPI + Uvicorn (single worker)
- **Database:** SQLite (WAL mode for speed and safety on HDD/SSD) + SQLAlchemy
- **Theme Studio:** Batman Dark Knight, Apple Liquid Glass, Cyberpunk, Minimal Professional + custom wallpapers + mandatory **Low Performance Mode**

---

## Project Structure

```text
self_host/
├── frontend/
│   ├── index.html
│   ├── login.html
│   ├── css/           # style.css, themes.css, responsive.css
│   ├── js/            # app, auth, dashboard, employees, files, tasks, chat, notifications, settings
│   └── assets/        # Original SVG wallpapers & icons
├── backend/
│   ├── main.py        # FastAPI app, reports, products, datasets, monitoring & static mount
│   ├── config.py      # Environment & path configuration
│   ├── database.py    # SQLite WAL engine & session
│   ├── models.py      # SQLAlchemy ORM models
│   ├── auth.py        # One-time admin setup, JWT, bcrypt, preferences, OTP reset
│   ├── employees.py   # Employee CRUD, pagination, CSV import/export, photos
│   ├── files.py       # Local file server, folders, streaming downloads
│   ├── tasks.py       # Task assignment & status tracking
│   ├── chat.py        # Lightweight WebSocket + REST team chat
│   ├── notifications.py
│   └── sms.py         # Real MSG91 (DLT) & Twilio gateway (disabled by default)
├── data/              # SQLite DB, uploads, photos, wallpapers, backups (gitignored)
├── logs/              # Lightweight application logs (gitignored)
├── start_server.bat
├── stop_server.bat
├── backup_server.bat
├── requirements.txt
├── .env.example
└── .gitignore
```

---

## Windows 7 (2 GB RAM) Compatibility Guide

- **Python version:** **Python 3.8.10** is the final official Python release supporting Windows 7. `requirements.txt` pins compatible ranges for both Python 3.8 and modern Python 3.10–3.12.
- **No Node.js / Docker / Redis needed:** FastAPI serves the static HTML/CSS/JS frontend directly.
- **Single worker:** `start_server.bat` runs Uvicorn with `--workers 1` to keep RAM usage minimal.
- **Low Performance Mode:** Users on older devices should open **Theme Studio → Low Performance Mode** to disable blur, animations, and wallpaper filters.
- **Network Security:** Do **not** expose a Windows 7 machine directly to the public internet. Keep it on your trusted office LAN (`http://192.168.x.x:8000`) and optionally restrict access with `ALLOWED_IP_PREFIXES=127.0.0.1,192.168.` in `.env`.

---

## Quick Start

1. Copy `.env.example` to `.env` (done automatically by `start_server.bat` if missing).
2. Double-click `start_server.bat` (or run `python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --workers 1`).
3. Open `http://127.0.0.1:8000` in your browser.
4. On the **first visit**, the login page detects that no administrator exists and opens the **Initial Administrator Setup** form. No default password is hardcoded.

---

## SMS Gateway Configuration

SMS delivery is **disabled by default** (`SMS_PROVIDER=disabled`) so testing never sends accidental messages.

- **MSG91 (Indian DLT):** Set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_SENDER_ID`, and your DLT template IDs in `.env`.
- **Twilio:** Set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` in `.env`.

All attempts and failures are logged in the **SMS Logs & Alerts** page (admin-only).

---

## Backup & Shutdown

- **Stop server safely:** Run `stop_server.bat` (or press `Ctrl+C` in the server console).
- **Backup database & files:** Run `backup_server.bat`. Timestamped backups are saved in `data/backups/`.
