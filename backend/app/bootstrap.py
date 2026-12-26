"""
Runs once at startup: bring the database up to date, then make sure the
platform admin and starter plans exist.

Every uvicorn worker calls this, so on PostgreSQL an advisory lock makes them
take turns instead of racing.
"""
import logging
from pathlib import Path

from sqlalchemy import inspect, text

from app.config import get_settings
from app.core.security import hash_password
from app.database import Base, SessionLocal, engine
from app.models import audit_log, billing, document, email_token, financials, issue, organisation, user, shipment, trusted_device, webhook  # noqa: F401
from app.models.billing import Plan
from app.models.user import User, UserRole

logger = logging.getLogger(__name__)
settings = get_settings()

# Starting points only. They are unpublished, so customers don't see them
# until the platform manager sets real prices and publishes them.
STARTER_PLANS = [
    dict(name="Solo", description="For one agent working alone", price_ngn=10_000, seat_limit=1,
         features=["Unlimited shipments", "Document storage", "Costs, payments and balances"]),
    dict(name="Team", description="For a small clearing company", price_ngn=35_000, seat_limit=5,
         features=["Unlimited shipments", "Document storage", "Costs, payments and balances", "Manager and staff roles"]),
    dict(name="Business", description="For a larger company with several desks", price_ngn=90_000, seat_limit=20,
         features=["Unlimited shipments", "Document storage", "Costs, payments and balances", "Manager and staff roles"]),
]


def migrate() -> None:
    """Apply Alembic migrations. Existing data is kept."""
    if engine.dialect.name != "postgresql":  # automated tests on SQLite
        Base.metadata.create_all(bind=engine)
        return

    from alembic import command
    from alembic.config import Config

    root = Path(__file__).resolve().parent.parent
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))

    tables = set(inspect(engine).get_table_names())
    if "users" in tables and "alembic_version" not in tables:
        if "organisations" not in tables:
            raise RuntimeError(
                "This database is from version 1.0, before organisations existed, and cannot be upgraded. "
                "Back up anything you need, then run: docker compose down -v"
            )
        # Created by version 1.1, which had no migrations: mark it as the baseline.
        logger.warning("Existing database found, upgrading it in place")
        command.stamp(cfg, "0001")
    command.upgrade(cfg, "head")


def seed_platform_admin() -> None:
    """The operator account from .env. It belongs to no organisation, so it can't read customer data."""
    with SessionLocal() as db:
        email = settings.ADMIN_EMAIL.lower()
        if db.query(User).filter(User.email == email).first():
            return
        db.add(User(
            email=email, full_name=settings.ADMIN_FULL_NAME,
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            role=UserRole.PLATFORM_ADMIN, organisation_id=None, is_active=True,
        ))
        db.commit()


def seed_plans() -> None:
    with SessionLocal() as db:
        if db.query(Plan).first() is None:
            db.add_all(Plan(**p, is_published=False) for p in STARTER_PLANS)
            db.commit()


def init_database() -> None:
    with engine.connect() as conn:
        lock = conn.dialect.name == "postgresql"
        if lock:
            conn.execute(text("SELECT pg_advisory_lock(727401)"))
        try:
            migrate()
            seed_platform_admin()
            seed_plans()
        finally:
            if lock:
                conn.execute(text("SELECT pg_advisory_unlock(727401)"))
