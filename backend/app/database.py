"""
Database engine and session factory.
Single source of truth for SQLAlchemy Base — all models import from here.
"""
from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings

settings = get_settings()

# Connections per worker. PostgreSQL allows 100 in all, and there are 2 workers.
POOL_SIZE, POOL_OVERFLOW = 10, 20

if settings.DATABASE_URL.startswith("sqlite"):
    # Used only by the automated tests.
    engine = create_engine(
        settings.DATABASE_URL,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
else:
    engine = create_engine(
        settings.DATABASE_URL,
        pool_pre_ping=True,  # survive DB restarts
        pool_size=POOL_SIZE,
        max_overflow=POOL_OVERFLOW,
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Shared declarative base. All models must inherit from this."""


def get_db():
    """FastAPI dependency — yields a DB session and always closes it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# What endpoints use. "function" gives the connection back as soon as the answer is ready, so a slow
# webhook or email, which runs after the answer, never holds one.
db_session = Depends(get_db, scope="function")
