from contextlib import asynccontextmanager
from pathlib import Path
import asyncio
from datetime import date

from fastapi import Depends, FastAPI, HTTPException, Query, Response, UploadFile, File, Request
from starlette.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError
from sqlalchemy.orm import Session

from . import ai, models, schemas
from .database import Base, engine, get_db


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="ActionDesk API", lifespan=lifespan)


@app.middleware("http")
async def bound_audio_request(request: Request, call_next):
    if request.url.path == "/api/transcribe" and request.method == "POST":
        # Bound the entire multipart body, including chunked requests, before parsing.
        limit = 10 * 1024 * 1024 + 65536
        async def read_body():
            body = bytearray()
            async for chunk in request.stream():
                if len(body) + len(chunk) > limit:
                    raise HTTPException(413, "Audio upload exceeds 10 MB.")
                body.extend(chunk)
            request._body = bytes(body)
        try:
            await asyncio.wait_for(read_body(), timeout=20)
        except asyncio.TimeoutError:
            return JSONResponse(status_code=408, content={"detail": "Audio upload timed out."})
        except HTTPException as exc:
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    return await call_next(request)


@app.post("/api/transcribe")
async def transcribe(file: UploadFile = File(...)):
    try:
        audio = await file.read(10 * 1024 * 1024 + 1)
        return await run_in_threadpool(ai.transcribe_audio, audio, file.content_type, file.filename)
    finally:
        await file.close()


@app.exception_handler(SQLAlchemyError)
async def database_error(request, exc):
    return JSONResponse(status_code=503, content={"detail": "Database unavailable. Please try again shortly."})


def meeting_or_404(db, meeting_id):
    meeting = db.get(models.Meeting, meeting_id)
    if meeting is None:
        raise HTTPException(404, "Meeting not found.")
    return meeting


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.post("/api/meetings", response_model=schemas.MeetingOut, status_code=201)
def create_meeting(payload: schemas.MeetingCreate, db: Session = Depends(get_db)):
    meeting = models.Meeting(**payload.model_dump())
    db.add(meeting)
    db.commit()
    return meeting


@app.get("/api/meetings", response_model=list[schemas.MeetingOut])
def list_meetings(db: Session = Depends(get_db)):
    return db.scalars(select(models.Meeting).order_by(models.Meeting.meeting_date.desc(), models.Meeting.id.desc())).all()


@app.get("/api/meetings/{meeting_id}", response_model=schemas.MeetingOut)
def get_meeting(meeting_id: int, db: Session = Depends(get_db)):
    return meeting_or_404(db, meeting_id)


@app.patch("/api/meetings/{meeting_id}", response_model=schemas.MeetingOut)
def update_meeting(meeting_id: int, payload: schemas.MeetingPatch, db: Session = Depends(get_db)):
    meeting = meeting_or_404(db, meeting_id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(meeting, key, value)
    db.commit()
    return meeting


@app.get("/api/meetings/{meeting_id}/participants", response_model=list[schemas.ParticipantOut])
def participants(meeting_id: int, db: Session = Depends(get_db)):
    meeting_or_404(db, meeting_id)
    return db.scalars(select(models.MeetingParticipant).where(models.MeetingParticipant.meeting_id == meeting_id)).all()


@app.post("/api/meetings/{meeting_id}/participants", response_model=schemas.ParticipantOut, status_code=201)
def add_participant(meeting_id: int, payload: schemas.ParticipantCreate, db: Session = Depends(get_db)):
    existing = participants(meeting_id, db)
    if any(p.name.casefold() == payload.name.casefold() for p in existing):
        raise HTTPException(409, "This participant is already in this meeting.")
    participant = models.MeetingParticipant(meeting_id=meeting_id, name=payload.name)
    db.add(participant)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This participant is already in this meeting.") from None
    return participant


@app.delete("/api/meetings/{meeting_id}/participants/{participant_id}", status_code=204)
def remove_participant(meeting_id: int, participant_id: int, db: Session = Depends(get_db)):
    meeting_or_404(db, meeting_id)
    participant = db.get(models.MeetingParticipant, participant_id)
    if participant is None or participant.meeting_id != meeting_id:
        raise HTTPException(404, "Participant not found.")
    db.delete(participant)
    db.commit()
    return Response(status_code=204)


@app.get("/api/meetings/{meeting_id}/allocation")
def allocation(meeting_id: int, db: Session = Depends(get_db)):
    roster = participants(meeting_id, db)
    rows = {p.name.casefold(): {"name": p.name, "participant_id": p.id, "source": "roster"} for p in roster}
    tasks = db.scalars(select(models.Task).where(models.Task.meeting_id == meeting_id)).all()
    rows[None] = {"name": None, "participant_id": None, "source": "unassigned"}
    for task in tasks:
        key = task.assignee.strip().casefold() if task.assignee and task.assignee.strip() else None
        if key not in rows:
            rows[key] = {"name": task.assignee, "participant_id": None, "source": "task"}
    for key, row in rows.items():
        assigned = [t for t in tasks if (t.assignee.strip().casefold() if t.assignee and t.assignee.strip() else None) == key]
        row.update(total=len(assigned), pending=sum(t.status == "pending" for t in assigned),
                   completed=sum(t.status == "completed" for t in assigned),
                   overdue=sum(t.status != "completed" and t.due_date is not None and t.due_date < date.today() for t in assigned),
                   task_ids=[t.id for t in assigned])
    return list(rows.values())


@app.post("/api/meetings/{meeting_id}/extract", response_model=schemas.Extraction)
def extract(meeting_id: int, db: Session = Depends(get_db)):
    meeting = meeting_or_404(db, meeting_id)
    return ai.extract_tasks(meeting.raw_notes, meeting.meeting_date)


@app.post("/api/meetings/{meeting_id}/tasks", response_model=list[schemas.TaskOut], status_code=201)
def save_tasks(meeting_id: int, payload: schemas.TaskBatch, db: Session = Depends(get_db)):
    meeting_or_404(db, meeting_id)
    tasks = [models.Task(meeting_id=meeting_id, **draft.model_dump()) for draft in payload.tasks]
    db.add_all(tasks)
    db.commit()  # Entire batch succeeds or the session rolls back on close.
    return tasks


@app.get("/api/tasks", response_model=list[schemas.TaskOut])
def list_tasks(status: schemas.Status | None = None, priority: schemas.Priority | None = None,
               assignee: str | None = Query(None, max_length=120), db: Session = Depends(get_db)):
    query = select(models.Task).order_by(models.Task.created_at.desc(), models.Task.id.desc())
    for field, value in (("status", status), ("priority", priority), ("assignee", assignee)):
        if value is not None:
            query = query.where(getattr(models.Task, field) == value)
    return db.scalars(query).all()


@app.patch("/api/tasks/{task_id}", response_model=schemas.TaskOut)
def update_task(task_id: int, payload: schemas.TaskPatch, db: Session = Depends(get_db)):
    task = db.get(models.Task, task_id)
    if task is None:
        raise HTTPException(404, "Task not found.")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(task, key, value)
    db.commit()
    return task


@app.delete("/api/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.get(models.Task, task_id)
    if task is None:
        raise HTTPException(404, "Task not found.")
    db.delete(task)
    db.commit()
    return Response(status_code=204)


dist = Path(__file__).resolve().parent / "static"
if (dist / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    if path == "api" or path.startswith("api/") or path.startswith("assets/"):
        raise HTTPException(404, "Not found.")
    if (dist / "index.html").is_file():
        return FileResponse(dist / "index.html")
    raise HTTPException(404, "Frontend not built. Use the Vite dev server for local development.")
