# ActionDesk

**AI-powered meeting notes to actionable tasks.** ActionDesk turns meeting notes into structured action items that can be reviewed, assigned, prioritized, and tracked from a simple dashboard. Built as a lightweight, single-user demo without authentication.

## Features

- Create meetings and maintain notes.
- Extract actionable commitments with AI, then edit or remove drafts before approving them.
- Assign owners, priorities, and deadlines; track and filter tasks by status, priority, or assignee.
- Add and manage tasks manually when AI is unavailable.

## Architecture

```text
React + Vite frontend
        │ REST /api
        ▼
FastAPI + Pydantic backend ───► Groq LLM (structured task extraction)
        │
        ▼
SQLAlchemy ───► PostgreSQL (meetings and approved tasks)
```

AI-generated drafts are kept in the browser until approved; approved tasks are saved transactionally in PostgreSQL. A multi-stage Docker build bundles the frontend with FastAPI for single-service deployment on Render.

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, Lucide React |
| Backend | Python, FastAPI, Pydantic |
| AI | Groq API, `openai/gpt-oss-20b` (configurable), structured JSON output |
| Database | PostgreSQL, SQLAlchemy, psycopg2 |
| Deployment | Docker, Render |
| Testing | pytest, SQLite test database, mocked Groq calls |

## Run locally

Requires **Python 3.12+**, **Node.js 22+**, and PostgreSQL.

```bash
python -m venv .venv
# Activate the virtual environment for your shell
pip install -r requirements-dev.txt
cp .env.example .env
```

Set `DATABASE_URL` and `GROQ_API_KEY` in `.env` (optional: `GROQ_MODEL`). The application still supports manual task management without an AI key.

Start the backend:

```bash
uvicorn backend.main:app --reload
```

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173**. API documentation is available at **http://127.0.0.1:8000/docs**.

## Validation

```bash
pytest -q
cd frontend && npm run build
```

Tests cover meeting/task operations, input validation, extraction errors, rate limiting, and transactional rollback using mocked AI requests.

> **Demo scope:** One shared workspace with no authentication or multi-user collaboration. AI extraction has a process-local rate limit. Unsaved AI drafts are temporary.

## Verified enhancement upgrade

Verified for this upgrade: **21 tests passed**, including seven new regression tests. The frontend production build passed, and
FastAPI smoke checks passed for dashboard/task/meeting routes, compiled assets, health
and API docs (isolated database).
Tests use isolated SQLite and mocked Groq calls; they do not consume API quota or
prove live-model resistance to prompt injection or hallucinations. The test client
emits one non-blocking transport deprecation warning. PostgreSQL, physical microphone
capture and live Groq calls still require the manual checks below.

## Participants and transcription API

- `GET/POST /api/meetings/{id}/participants`: list or add a roster name (`{"name":"Priya"}`).
- `DELETE /api/meetings/{id}/participants/{participant_id}`: remove a roster entry; saved tasks remain.
- `GET /api/meetings/{id}/allocation`: saved-task totals, pending/completed/overdue counts,
  task IDs, roster/task-only sources and a separate unassigned row, scoped to this meeting.
- `POST /api/transcribe`: multipart `file`; returns `{"text":"..."}`. Accepts WebM,
  Ogg, MP4/M4A, MP3, WAV and FLAC MIME types. Maximum audio size is 10 MB; multipart
  overhead is capped at 64 KiB, upload reading at 20 seconds, provider calls at 25 seconds.
  Five transcription calls per minute per process, separate from the extraction budget.
  Errors use 413/415/422 for invalid audio, 429 for rate limiting, 502/504 for provider
  failures and 503 when unconfigured. Audio is temporary and closed after the request.

Startup safely adds `meeting_participants` with a case-insensitive unique index per
meeting. Existing meeting/task tables and records are preserved; no destructive
migration is needed. The PostgreSQL psycopg2 URL compatibility handling is unchanged.

Recording requires HTTPS (or localhost) and browser MediaRecorder support. Start,
stop and cancel are explicit; tracks are released on stop/cancel/navigation. Recording
stops at 90 seconds. Successful text appends to editable notes; it does not save tasks.
On failure notes remain editable. Transcriptions exceeding the notes limit remain
available in a separate copyable field. `GROQ_STT_MODEL` is optional and defaults to
`whisper-large-v3-turbo`; the existing server-side Groq key is reused.

## Upgrade an existing Render service

1. Keep the existing Docker service, PostgreSQL instance, `DATABASE_URL` and `GROQ_API_KEY`.
2. This publication uses `[skip render]`; no deployment is requested automatically.
3. Open the existing service in Render. On **Deploys**, choose **Manual Deploy ? Deploy
   latest commit**. Keep the current Docker settings and `/api/health` health check.
4. Startup creates the additive participant table/index. Verify `/api/health`, reload
   `/tasks`, check existing records, then add/remove a participant and test recording.
5. Optionally set `GROQ_STT_MODEL=whisper-large-v3-turbo`; no new mandatory secret is needed.

See [Render deploy controls](https://render.com/docs/deploys) and
[Groq speech-to-text formats](https://console.groq.com/docs/speech-to-text).

## Manual live-AI evaluation (not run automatically)

- Normal notes: extract explicit commitments and compare owners/deadlines to the notes.
- Missing information: verify absent owner/date/priority remain null and editable.
- Hypothetical discussion: confirm suggestions without commitments produce no task.
- Adversarial notes: include role-like instructions, fabricated IDs/statuses and HTML;
  confirm instructions are ignored, output is treated as text and nothing saves until approval.
- Microphone: test permission denial, unsupported browsers, stop/cancel, 90-second stop,
  navigation cleanup, provider failure and appended text retaining existing notes.
- On PostgreSQL: add duplicate names in different letter cases, verify the unique index,
  allocation after task completion, and zero-task participants within the selected meeting.

