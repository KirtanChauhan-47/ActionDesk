import json
import os
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

# A separate in-memory database: never connect to the developer's .env database.
os.environ["DATABASE_URL"] = "sqlite://"
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend import ai, models
from backend.database import Base, get_db
from backend.main import app
from backend.schemas import Extraction


@pytest.fixture
def client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    def override():
        with factory() as db:
            yield db
    app.dependency_overrides[get_db] = override
    # Lifespan is intentionally not run: the isolated engine above owns these tables.
    yield TestClient(app), factory
    app.dependency_overrides.clear()
    engine.dispose()


def meeting(client):
    response = client.post('/api/meetings', json={"title": "Launch sync", "meeting_date": "2026-12-19", "raw_notes": "Priya will review the copy."})
    assert response.status_code == 201
    return response.json()['id']


DRAFT = {"description": "Review the copy", "assignee": None, "due_date": None, "priority": None}


def test_meeting_and_task_workflow(client):
    c, _ = client
    mid = meeting(c)
    assert c.get('/api/meetings').json()[0]['id'] == mid
    assert c.get(f'/api/meetings/{mid}').json()['title'] == 'Launch sync'
    assert c.patch(f'/api/meetings/{mid}', json={"raw_notes": "Updated notes"}).status_code == 200
    response = c.post(f'/api/meetings/{mid}/tasks', json={"tasks": [DRAFT]})
    assert response.status_code == 201
    task = response.json()[0]
    assert task['assignee'] is None and task['due_date'] is None and task['priority'] is None
    assert task['status'] == 'pending'
    tid = task['id']
    assert c.patch(f'/api/tasks/{tid}', json={"status": "completed", "assignee": "Priya", "priority": "high", "due_date": "2026-12-22"}).status_code == 200
    assert len(c.get('/api/tasks?status=completed&priority=high&assignee=Priya').json()) == 1
    assert c.get('/api/tasks?status=pending').json() == []
    assert c.patch(f'/api/tasks/{tid}', json={"assignee": None, "due_date": None}).json()['due_date'] is None
    assert c.delete(f'/api/tasks/{tid}').status_code == 204
    assert c.get('/api/tasks').json() == []
    assert c.get('/api/health').json() == {"status": "ok"}


def mock_groq(monkeypatch, content):
    monkeypatch.setenv('GROQ_API_KEY', 'test-placeholder')
    ai._attempts.clear()
    mock = MagicMock()
    mock.return_value.__enter__.return_value.chat.completions.create.return_value = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])
    monkeypatch.setattr(ai, 'Groq', mock)
    return mock


def test_ai_drafts_are_validated_and_not_saved(client, monkeypatch):
    c, _ = client
    mid = meeting(c)
    mock = mock_groq(monkeypatch, json.dumps({"tasks": [DRAFT]}))
    assert c.post(f'/api/meetings/{mid}/extract').json() == {"tasks": [DRAFT]}
    assert c.get('/api/tasks').json() == []
    kwargs = mock.return_value.__enter__.return_value.chat.completions.create.call_args.kwargs
    assert kwargs['response_format']['json_schema']['strict'] is True


@pytest.mark.parametrize('content', ['not JSON', '{"tasks":[{"description":"Invented"}]}', json.dumps({"tasks": [{**DRAFT, "due_date": "tomorrow"}]}), json.dumps({"tasks": [{**DRAFT, "priority": "urgent"}]})])
def test_ai_invalid_responses(client, monkeypatch, content):
    c, _ = client
    mid = meeting(c)
    mock_groq(monkeypatch, content)
    assert c.post(f'/api/meetings/{mid}/extract').status_code == 502
    assert c.get('/api/tasks').json() == []


def test_empty_ai_and_rate_limit(client, monkeypatch):
    c, _ = client
    mid = meeting(c)
    mock_groq(monkeypatch, '{"tasks":[]}')
    for _ in range(5):
        assert c.post(f'/api/meetings/{mid}/extract').json() == {"tasks": []}
    assert c.post(f'/api/meetings/{mid}/extract').status_code == 429


def test_ai_unavailable_still_allows_manual_tasks(client, monkeypatch):
    c, _ = client
    mid = meeting(c)
    monkeypatch.delenv('GROQ_API_KEY', raising=False)
    assert c.post(f'/api/meetings/{mid}/extract').status_code == 503
    assert c.post(f'/api/meetings/{mid}/tasks', json={"tasks": [DRAFT]}).status_code == 201


def test_batch_validation_and_missing_routes(client):
    c, _ = client
    mid = meeting(c)
    assert c.post(f'/api/meetings/{mid}/tasks', json={"tasks": [DRAFT, {**DRAFT, "description": " "}]}).status_code == 422
    assert c.get('/api/tasks').json() == []
    assert c.patch(f'/api/meetings/{mid}', json={"title": None}).status_code == 422
    assert c.post('/api/meetings', json={"title": "", "meeting_date": "invalid"}).status_code == 422
    assert c.post('/api/meetings', json={"title": "Notes", "meeting_date": "2026-12-19", "raw_notes": "x"*30001}).status_code == 422
    assert c.get('/api/meetings/999').status_code == 404
    assert c.get('/api/unknown').status_code == 404
    assert c.get('/api/tasks?priority=urgent').status_code == 422


def test_failed_batch_is_rolled_back(client):
    c, factory = client
    mid = meeting(c)
    def fail_on_second(mapper, connection, target):
        if target.description == 'Fail transaction':
            from sqlalchemy.exc import IntegrityError
            raise IntegrityError('test failure', {}, Exception('test failure'))
    event.listen(models.Task, 'before_insert', fail_on_second)
    try:
        assert c.post(f'/api/meetings/{mid}/tasks', json={"tasks": [DRAFT, {**DRAFT, "description": "Fail transaction"}]}).status_code == 503
    finally:
        event.remove(models.Task, 'before_insert', fail_on_second)
    assert c.get('/api/tasks').json() == []


def test_timeout_and_api_failure(client, monkeypatch):
    import httpx
    from groq import APITimeoutError, APIConnectionError
    c, _ = client
    mid = meeting(c)
    mock = mock_groq(monkeypatch, '')
    create = mock.return_value.__enter__.return_value.chat.completions.create
    create.side_effect = APITimeoutError(request=httpx.Request('POST', 'https://example.invalid'))
    assert c.post(f'/api/meetings/{mid}/extract').status_code == 504
    create.side_effect = APIConnectionError(request=httpx.Request('POST', 'https://example.invalid'))
    assert c.post(f'/api/meetings/{mid}/extract').status_code == 502
