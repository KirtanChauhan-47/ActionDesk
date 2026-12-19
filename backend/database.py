import os

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv()
url = os.getenv("DATABASE_URL", "")
if not url:
    raise RuntimeError("Set DATABASE_URL in .env before starting ActionDesk.")
# SQLAlchemy 2.1 defaults to psycopg 3; production installs psycopg2-binary.
# Select that driver explicitly for both standard PostgreSQL URL schemes.
for prefix in ("postgres://", "postgresql://"):
    if url.startswith(prefix):
        url = url.replace(prefix, "postgresql+psycopg2://", 1)
        break
engine = create_engine(url, pool_pre_ping=True, **(
    {"connect_args": {"check_same_thread": False}} if url.startswith("sqlite") else {}
))
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    with SessionLocal() as session:
        yield session
