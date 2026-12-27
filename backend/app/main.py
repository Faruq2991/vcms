"""
D Odogwu, software for clearing agents. FastAPI entry point.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.api.routers import auth, billing, dashboard, documents, financials, issues, platform, reference, shipments, team, webhooks
from app.config import get_settings
from app.core.busy import WaitInLine
from app.core.limiter import limiter
from app.bootstrap import init_database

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
