from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.core.config import settings
from app.core.logging import logger
from app.api.api_v1 import api_router
from app.middleware.tenant_context import TenantContextMiddleware
from app.middleware.error_handler import (
    http_exception_handler,
    integrity_error_handler,
    validation_exception_handler,
    generic_exception_handler,
)
from app.db.base import Base
from app.db.session import engine


async def verify_database_role() -> None:
    """
    RLS is silently skipped for superusers and BYPASSRLS roles. Refuse to run that
    way in production and say so loudly in development.
    """
    async with engine.connect() as conn:
        bypasses = (
            await conn.execute(
                text(
                    "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user"
                )
            )
        ).scalar()
    if not bypasses:
        return
    message = (
        "DATABASE_URL connects with a role that bypasses Row-Level Security. "
        "Use the restricted shopsync_app role (see README)."
    )
    if settings.is_production:
        raise RuntimeError(message)
    logger.warning(message)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.PROJECT_NAME} in {settings.ENVIRONMENT} mode...")
    # For zero-setup SQLite runs, automatically ensure tables exist
    if settings.DATABASE_URL.startswith("sqlite"):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        logger.warning("Running on SQLite: Row-Level Security is not available.")
    else:
        try:
            await verify_database_role()
        except (OSError, DBAPIError) as exc:
            if settings.is_production:
                raise
            logger.error(f"Database is not reachable: {exc.__class__.__name__}")
    yield
    logger.info("Shutting down ShopSync...")
    await engine.dispose()


app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="Multi-Tenant SaaS Backend for Shopify Store Integration & Data Synchronization",
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# 1. CORS Configuration (Allows independent React frontend at http://localhost:5173)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.FRONTEND_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 2. Tenant Context Middleware (Tracks tenant_id & request_id across async request lifecycle)
app.add_middleware(TenantContextMiddleware)

# 3. Centralized Exception Handlers
app.add_exception_handler(StarletteHTTPException, http_exception_handler)
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(IntegrityError, integrity_error_handler)
app.add_exception_handler(Exception, generic_exception_handler)

# 4. Include Versioned API Routes (/api/v1)
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.get("/health", tags=["Health"])
async def health_check():
    """Health check endpoint for container orchestrators and status monitoring."""
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "environment": settings.ENVIRONMENT,
        "api_version": "v1",
    }


@app.get("/", tags=["Root"])
async def root():
    return {
        "message": "Welcome to ShopSync Multi-Tenant SaaS API",
        "docs": "/docs",
        "api_v1": settings.API_V1_STR,
    }
