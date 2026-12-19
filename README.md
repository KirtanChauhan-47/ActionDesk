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
