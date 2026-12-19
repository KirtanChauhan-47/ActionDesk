from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from . import ai, models, schemas
from .database import Base, engine, get_db


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="ActionDesk API", lifespan=lifespan)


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
