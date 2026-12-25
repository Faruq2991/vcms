"""
VCMS — Vehicle Clearing Management System. FastAPI entry point.
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text

from app.api.routers import auth, dashboard, documents, financials, platform, team, vehicles, webhooks
from app.config import get_settings
from app.core.limiter import limiter
from app.core.security import hash_password
from app.database import Base, SessionLocal, engine
from app.models import audit_log, document, financials as fin_model, organisation, user, vehicle, webhook  # noqa: F401
from app.models.user import User, UserRole

logger = logging.getLogger(__name__)
settings = get_settings()


def seed_platform_admin() -> None:
    """
    Create the platform operator account from .env on first run.
    It belongs to no organisation, so it cannot read any customer's data.
    """
    db = SessionLocal()
    try:
        email = settings.ADMIN_EMAIL.lower()
        if db.query(User).filter(User.email == email).first():
            return
        db.add(User(
            email=email, full_name=settings.ADMIN_FULL_NAME,
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            role=UserRole.PLATFORM_ADMIN, organisation_id=None, is_active=True,
        ))
        db.commit()
        logger.info("Platform admin created: %s", email)
    except Exception:
        db.rollback()
        logger.exception("Failed to create platform admin")
    finally:
        db.close()


def init_database() -> None:
    """
    Create tables and seed the admin. Each uvicorn worker runs this at startup,
    so on PostgreSQL an advisory lock makes them take turns instead of racing.
    """
    with engine.connect() as conn:
        locked = conn.dialect.name == "postgresql"
        if locked:
            conn.execute(text("SELECT pg_advisory_lock(727401)"))
        try:
            Base.metadata.create_all(bind=engine)
            seed_platform_admin()
        finally:
            if locked:
                conn.execute(text("SELECT pg_advisory_unlock(727401)"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title="VCMS — Vehicle Clearing Management System",
    description="API for managing vehicle imports through Nigerian ports",
    version="1.1.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.ENVIRONMENT != "production" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT != "production" else None,
    openapi_url="/openapi.json",
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS: production uses the explicit list from .env (empty list = same-origin only).
# Development allows localhost / private-network origins. Never a wildcard with credentials.
if settings.ENVIRONMENT == "production":
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.cors_origins_list, allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"],
    )

API_PREFIX = "/api"
for r in (auth, team, vehicles, documents, financials, webhooks, dashboard, platform):
    app.include_router(r.router, prefix=API_PREFIX)


@app.get("/health")
def health_check():
    return {"status": "ok"}
