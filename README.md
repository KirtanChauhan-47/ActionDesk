# ActionDesk

A small AI meeting action tracker. Create meetings, edit notes, extract editable action
items, approve a batch, and track completion with status, priority, and assignee filters.
No authentication or collaboration: this is a single-manager demo.

## Architecture

- `frontend/`: React + Vite, Tailwind CSS, Lucide icons. Dashboard, meeting workspace, all tasks.
- `backend/`: FastAPI, Pydantic validation, SQLAlchemy models, Groq extraction.
- PostgreSQL stores meetings and approved tasks. AI drafts stay in browser memory until approved.
- One multi-stage Docker image builds the frontend and serves it through FastAPI with relative `/api` URLs.
- Tables are initialized on startup. Batch writes use one database transaction.

## Local setup (Windows PowerShell)

Requires Python 3.12+, Node.js 22+, and an existing PostgreSQL database.

```powershell
cd C:\Users\Kirtan\Desktop\ActionDesk
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
notepad .env
```

Set `DATABASE_URL` to a PostgreSQL connection string. For local access to Render,
use the existing database's **External Database URL**, allow your IP in its access
rules, and use `sslmode=require`. Do not commit `.env` or paste credentials into chat.
Set `GROQ_API_KEY` for extraction. `GROQ_MODEL` defaults to `openai/gpt-oss-20b`.
Without a Groq key, meeting management and manual task creation still work.

Terminal 1:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
cd C:\Users\Kirtan\Desktop\ActionDesk\frontend
npm.cmd ci
npm.cmd run dev
```

Open http://localhost:5173. Vite proxies `/api` to port 8000. API docs:
http://127.0.0.1:8000/docs. `npm.cmd` avoids PowerShell script-policy restrictions.

## Checks

```powershell
.\.venv\Scripts\python.exe -m pytest -q
cd frontend
npm.cmd run build
```

Verified in this workspace: **11 tests passed**, frontend production build passed,
and FastAPI served `/`, `/tasks`, `/meetings/1`, compiled JS/CSS, and `/api/health`
successfully; unknown API paths returned 404. The test client emitted a deprecation
warning about its HTTP transport; Lucide emitted non-blocking `use client` bundling
warnings. Docker is not installed here, so the image was not run. Real PostgreSQL
and Groq service calls have not been exercised.

Tests use an isolated in-memory SQLite database and mocked Groq calls, with no API
quota usage. They cover CRUD, missing values, filtering, malformed extraction,
timeouts, unavailable AI, rate limiting, and transactional rollback. PostgreSQL
connectivity and real model extraction need the configured services to verify.

## GitHub

Repository: https://github.com/KirtanChauhan-47/ActionDesk
The supplied URL identifies the repository owner as **KirtanChauhan-47**.

```powershell
git add .
git commit -m "Build ActionDesk meeting action tracker"
git branch -M main
git remote add origin https://github.com/KirtanChauhan-47/ActionDesk.git
git push -u origin main
```

If `origin` already exists, use `git remote set-url origin` with the same URL.
Authenticate with a GitHub account that has write access. Never embed a token in the remote URL.

## Deploy manually to Render

Do not create a new database; reuse the existing Render PostgreSQL instance.

1. Push this repository to GitHub. In Render select **New → Web Service** and connect `KirtanChauhan-47/ActionDesk`.
2. Use these exact service settings:

| Setting | Value |
| --- | --- |
| Name | `actiondesk` |
| Branch | `main` |
| Language / Runtime | `Docker` |
| Region | Same region as the existing PostgreSQL database |
| Root directory | Leave blank (repository root) |
| Dockerfile path | `./Dockerfile` |
| Docker build context | `.` |
| Docker command | Leave blank (uses Dockerfile CMD) |
| Health check path | `/api/health` |
| Auto-deploy | Off, for manual assessment deployments |

3. Add server-side environment variables:
   - `DATABASE_URL`: existing database's **Internal Database URL** (same account/region).
   - `GROQ_API_KEY`: your key, entered in Render only.
   - `GROQ_MODEL`: `openai/gpt-oss-20b`.
   - `PORT`: leave unset; Render supplies it. Local Docker defaults to 8000.
4. Select an instance plan, then create the web service when ready. No separate build/start commands or frontend service are needed. Startup creates tables automatically.
5. Confirm `/api/health` returns `{"status":"ok"}`. Open the service URL and run the checklist below. Reload `/tasks` to confirm SPA routing.

References: [Render PostgreSQL connections](https://render.com/docs/postgresql-creating-connecting),
[health checks](https://render.com/docs/health-checks),
[Groq structured output](https://console.groq.com/docs/structured-outputs).

Optional local container check (Docker installed):

```powershell
docker build -t actiondesk .
docker run --rm --env-file .env -p 8000:8000 actiondesk
```

## Manual smoke test

- Create a meeting dated December 19, 2026; use `sample-meeting.md` or **Use sample notes**.
- Save notes, return to dashboard, and reopen the meeting; verify persistence.
- Extract: four drafts should appear; the hypothetical referral discussion should not.
- Check missing values show “Not specified”; edit, remove, and manually add draft tasks.
- Approve once. Verify saved tasks appear in the meeting, dashboard counts, and All tasks.
- Filter status, priority, and assignee; edit a task, complete/reopen it, then delete it.
- With AI unavailable, verify the error is readable and manual tasks can still be approved.
- Check a narrow viewport and refresh a nested route on the deployed app.

## Demo limits

All visitors share the same unauthenticated workspace. Extraction has a process-wide
budget of five attempts per minute, a 25-second network timeout, no automatic SDK
retries, a 30,000-character note limit, and at most 100 drafts per batch. This is
appropriate for a one-process assessment demo; a scaled service would need a shared
rate limiter. Frontend submissions are locked while saving; automatic retries are
not performed. After an ambiguous network failure, check saved tasks before retrying.
Unsaved drafts are temporary and disappear if the page is closed.
