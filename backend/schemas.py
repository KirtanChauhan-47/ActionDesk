from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Assignee = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Priority = Literal["low", "medium", "high"]
Status = Literal["pending", "completed"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class MeetingCreate(StrictModel):
    title: Title
    meeting_date: date
    raw_notes: str = Field(default="", max_length=30000)


class MeetingPatch(StrictModel):
    title: Title | None = None
    meeting_date: date | None = None
    raw_notes: str | None = Field(default=None, max_length=30000)

    @model_validator(mode="after")
    def reject_nulls(self):
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Meeting fields cannot be null")
        return self


class MeetingOut(MeetingCreate):
    id: int
    created_at: datetime


class TaskDraft(StrictModel):
    description: Description
    assignee: Assignee | None
    due_date: date | None
    priority: Priority | None


class Extraction(StrictModel):
    tasks: list[TaskDraft] = Field(max_length=100)


class TaskBatch(StrictModel):
    tasks: list[TaskDraft] = Field(min_length=1, max_length=100)


class TaskPatch(StrictModel):
    description: Description | None = None
    assignee: Assignee | None = None
    due_date: date | None = None
    priority: Priority | None = None
    status: Status | None = None

    @model_validator(mode="after")
    def reject_required_nulls(self):
        for field in ("description", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class TaskOut(TaskDraft):
    id: int
    meeting_id: int
    status: Status
    created_at: datetime


class ParticipantCreate(StrictModel):
    name: Assignee


class ParticipantOut(ParticipantCreate):
    id: int
    meeting_id: int
