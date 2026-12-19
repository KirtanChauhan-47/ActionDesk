import os

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv()
url = os.getenv("DATABASE_URL", "")
if not url:
    raise RuntimeError("Set DATABASE_URL in .env before starting ActionDesk.")
if url.startswith("postgres://"):
    url = url.replace("postgres://", "postgresql://", 1)
engine = create_engine(url, pool_pre_ping=True, **(
    {"connect_args": {"check_same_thread": False}} if url.startswith("sqlite") else {}
))
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    with SessionLocal() as session:
        yield session
