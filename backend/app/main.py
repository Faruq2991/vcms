"""
D Odogwu, software for clearing agents. FastAPI entry point.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.routers import auth, billing, dashboard, documents, financials, issues, platform, reference, shipments, team, webhooks
from app.config import get_settings
from app.core.busy import WaitInLine
from app.core.limiter import limiter
from app.bootstrap import init_database
from app.database import db_session

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    description="API for managing vehicle and container imports through Nigerian ports",
    version="1.3.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.ENVIRONMENT != "production" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT != "production" else None,
    openapi_url="/openapi.json",
)

app.add_middleware(WaitInLine)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS: production uses the explicit list from .env (empty list = same-origin only).
# Development allows localhost / private-network origins. Never a wildcard with credentials.
if settings.ENVIRONMENT == "production":
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.cors_origins_list, allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"],
    )

API_PREFIX = "/api"
for r in (auth, team, reference, shipments, documents, financials, issues, webhooks, dashboard, billing, platform):
    app.include_router(r.router, prefix=API_PREFIX)


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.api_route(f"{API_PREFIX}/health", methods=["GET", "HEAD"], include_in_schema=False)
def ready(response: Response, db: Session = db_session):
    """
    For an outside monitor, which sends the warning when this stops answering "ok".
    It goes through nginx, the app and the database, as a customer does. It says nothing else, as anyone can open it.
    """
    response.headers["Cache-Control"] = "no-store"
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        response.status_code = 503
        return {"status": "down"}
    return {"status": "ok"}
