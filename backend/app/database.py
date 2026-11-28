import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATABASE_URL = (
    "sqlite:///" + str(PROJECT_ROOT / "backend" / "data" / "safemove.db")
)


def create_database(database_url: str | None = None) -> tuple[Engine, sessionmaker]:
    url = database_url or os.environ.get("SAFEMOVE_DATABASE_URL", DEFAULT_DATABASE_URL)
    if url.startswith("sqlite:///") and ":memory:" not in url:
        Path(url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)

    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine_options = {}
    if url in {"sqlite://", "sqlite:///:memory:"}:
        engine_options["poolclass"] = StaticPool

    engine = create_engine(url, connect_args=connect_args, **engine_options)
    session_factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    return engine, session_factory
