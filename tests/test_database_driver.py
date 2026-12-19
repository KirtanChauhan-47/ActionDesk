import os
import subprocess
import sys

import pytest


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg2"])
def test_postgresql_startup_loads_declared_driver(scheme):
    # Placeholder credentials only; engine construction opens no connection.
    env = {**os.environ, "DATABASE_URL": f"{scheme}://test:test@localhost/test"}
    result = subprocess.run(
        [sys.executable, "-c", (
            "from backend.database import engine; "
            "assert engine.dialect.driver == 'psycopg2'; "
            "assert engine.dialect.dbapi.__name__ == 'psycopg2'"
        )],
        env=env, capture_output=True, text=True,
    )
    assert result.returncode == 0, "PostgreSQL engine could not load psycopg2"
