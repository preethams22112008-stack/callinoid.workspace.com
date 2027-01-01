# CALLINOID — Free GitHub Pages + Render Hosting Guide

Host **CALLINOID** online 24/7 from anywhere in the world — **zero Windows 7 updates required**!

- **Frontend (`frontend/`)** → **GitHub Pages** (free HTTPS site, auto-deployed by GitHub Actions)
- **Backend (`backend/`)** → **Render** (free Python 3.12 web service, auto-deployed from the same repo)

---

## Step 1: Create a New GitHub Repository & Push `self_host/`

1. Create a new **empty** repository on GitHub (e.g. `callinoid-app`).
   *(Set it to **Private** or **Public** — your `.env` and `data/callinoid.db` are safely ignored by `.gitignore`.)*
2. From inside the `self_host` folder on your PC, run:
   ```bash
   git init
   git branch -M main
   git add .
   git commit -m "Initial CALLINOID upload"
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git push -u origin main
   ```

> **Security Check:** `.env` (your Gmail App Password), `data/callinoid.db`, and `data/uploads/` are automatically excluded by `.gitignore`.

---

## Step 2: Turn On GitHub Pages

1. On GitHub, open your repository → **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. The workflow `.github/workflows/deploy.yml` will run automatically and publish your live frontend URL:
   `https://<YOUR_USERNAME>.github.io/<YOUR_REPO>/`

---

## Step 3: Deploy the Python Backend on Render

1. Go to https://render.com → sign in with GitHub.
2. Click **New → Blueprint** → select your repository (it automatically reads `render.yaml`!).
3. When prompted, enter these secret Environment Variables:
   - **`GMAIL_APP_PASSWORD`** = your 16-character Google App Password (no spaces)
   - **`CORS_ORIGINS`** = `https://<YOUR_USERNAME>.github.io`
4. Click **Apply**. Render will build and start your FastAPI backend and give you a URL like:
   `https://callinoid-backend.onrender.com`

---

## Step 4: Connect Frontend to Your Render URL

If your Render backend URL is different from `https://callinoid-backend.onrender.com`, update line 9 of `frontend/js/config.js`:

```js
window.CALLINOID_API_BASE = isLocal ? "" : "https://YOUR-ACTUAL-RENDER-URL.onrender.com";
```

Commit & push — GitHub Pages automatically updates in ~30 seconds!

---

## Important Note About Free Render Storage

Render's free tier uses temporary disk storage (restarts reset local SQLite files). For permanent 24/7 data, either:
- Attach a small **Render Disk** (`data/`), **or**
- Export your database backups regularly via CSV / download from the app.
