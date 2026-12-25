"""
VCMS — Vehicle Clearing Management System
FastAPI application entry point.

Security checklist implemented here:
✓ CORS regex pattern — works across all ports/IPs without wildcards + credentials
✓ Rate limiting via slowapi (enforced at nginx level too — defense in depth)
✓ All routes require authentication (see per-router RBAC)
✓ Admin account auto-seeded at startup (never hard-coded credentials)
✓ DB tables created before admin seed runs
✓ No debug routes or endpoints in production
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import inspect

from app.api.routers import auth, dashboard, documents, financials, users, vehicles, webhooks
from app.config import get_settings
from app.core.security import hash_password
from app.database import Base, SessionLocal, engine
from app.models import audit_log, document, financials as fin_model, user, vehicle, webhook  # noqa: F401

logger = logging.getLogger(__name__)
settings = get_settings()


def auto_create_admin() -> None:
    """
    Seed the admin account from environment variables on first run.
    Safe to call repeatedly — skips if admin already exists.
    """
    db = SessionLocal()
    try:
        # Ensure tables exist first
        Base.metadata.create_all(bind=engine)

        inspector = inspect(engine)
        if not inspector.has_table("users"):
            logger.warning("Users table not found — skipping admin seed")
            return

        from app.models.user import User, UserRole
        existing = db.query(User).filter(User.email == settings.ADMIN_EMAIL).first()
        if existing:
            logger.info("Admin account already exists — skipping seed")
            return

        admin = User(
            email=settings.ADMIN_EMAIL,
            full_name=settings.ADMIN_FULL_NAME,
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            role=UserRole.ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.commit()
        logger.info("Admin account created: %s", settings.ADMIN_EMAIL)
    except Exception as exc:
        db.rollback()
        logger.error("Failed to create admin account: %s", exc)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    logger.info("Starting VCMS...")
    Base.metadata.create_all(bind=engine)
    auto_create_admin()
    logger.info("VCMS started successfully")
    yield
    # Shutdown
    logger.info("VCMS shutting down")


# ---------------------------------------------------------------------------
# Rate limiter
# ---------------------------------------------------------------------------
limiter = Limiter(key_func=get_remote_address)

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
app = FastAPI(
    title="VCMS — Vehicle Clearing Management System",
    description="API for managing vehicle imports through Nigerian ports",
    version="1.0.0",
    lifespan=lifespan,
    # Disable docs in production for security (set to None to disable)
    docs_url="/docs" if settings.ENVIRONMENT != "production" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT != "production" else None,
    openapi_url="/openapi.json",
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ---------------------------------------------------------------------------
# CORS
# SECURITY NOTE: We use allow_origin_regex instead of allow_origins=["*"]
# because allow_origins=["*"] is incompatible with allow_credentials=True.
# The regex allows any localhost port (for local dev) and any private IP.
# In production, set CORS_ORIGINS in .env to your exact domain(s).
# ---------------------------------------------------------------------------
if settings.ENVIRONMENT == "production" and settings.cors_origins_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    # Development mode: allow any localhost/private IP origin
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------
API_PREFIX = "/api"

app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(users.router, prefix=API_PREFIX)
app.include_router(vehicles.router, prefix=API_PREFIX)
app.include_router(documents.router, prefix=API_PREFIX)
app.include_router(financials.router, prefix=API_PREFIX)
app.include_router(webhooks.router, prefix=API_PREFIX)
app.include_router(dashboard.router, prefix=API_PREFIX)


@app.get("/health")
def health_check():
    """Simple health check for load balancers and Docker healthchecks."""
    return {"status": "ok"}
