import asyncio
import os
import sys
from typing import AsyncGenerator
from urllib.parse import urlparse
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker
from sqlalchemy.pool import StaticPool, NullPool
from sqlalchemy import text

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import app

# ==============================================================================
# CRITICAL DATABASE SAFETY GUARDS FOR AUTOMATED TESTS
# ==============================================================================

def validate_and_get_test_database_url() -> tuple[str, str, bool]:
    """
    Validates that tests run exclusively against an isolated test database.
    Strictly aborts execution if TEST_DATABASE_URL is missing or targets the
    development database (shopsync_db).
    """
    raw_test_url = getattr(settings, "TEST_DATABASE_URL", None) or os.environ.get("TEST_DATABASE_URL")
    
    # Requirement 3: Never fall back to DATABASE_URL
    if not raw_test_url:
        raise RuntimeError(
            "CRITICAL DATABASE SAFETY ABORT: 'TEST_DATABASE_URL' is missing! "
            "Automated tests are strictly forbidden from running against DATABASE_URL "
            "or without an explicit dedicated test database. "
            "Set TEST_DATABASE_URL pointing to 'shopsync_test_db'."
        )

    # Parse URLs for safety verification
    clean_test_url = raw_test_url.replace("postgresql+asyncpg://", "http://").replace("sqlite+aiosqlite://", "http://")
    parsed_test = urlparse(clean_test_url)
    target_db_name = parsed_test.path.lstrip("/").lower()

    clean_dev_url = settings.DATABASE_URL.replace("postgresql+asyncpg://", "http://").replace("sqlite+aiosqlite://", "http://")
    parsed_dev = urlparse(clean_dev_url)
    dev_db_name = parsed_dev.path.lstrip("/").lower()

    # Requirement 1 & 3: Tests MUST NEVER connect to the development database shopsync_db
    prohibited_db_names = {"shopsync_db", "shopsync", dev_db_name}
    if target_db_name in prohibited_db_names:
        raise RuntimeError(
            f"CRITICAL DATABASE SAFETY VIOLATION: TEST_DATABASE_URL points to prohibited database '{target_db_name}'! "
            f"Tests MUST NEVER connect to the development database ('{dev_db_name}'). "
            "Test execution has been aborted immediately to prevent data loss."
        )

    is_postgres = "postgresql" in raw_test_url

    # PostgreSQL safety assertion: database name must explicitly contain 'test'
    if is_postgres and "test" not in target_db_name:
        raise RuntimeError(
            f"CRITICAL DATABASE SAFETY VIOLATION: PostgreSQL test database '{target_db_name}' does not contain 'test'. "
            "Tests must target an explicitly designated test database such as 'shopsync_test_db'."
        )

    return raw_test_url, target_db_name, is_postgres


TEST_DATABASE_URL, EXPECTED_TEST_DB_NAME, is_postgres = validate_and_get_test_database_url()

# The admin engine prepares and truncates the schema. The app engine serves every
# request and background task as the restricted role, exactly like a real
# deployment: if it ran as a superuser, RLS would be bypassed and never tested.
APP_ROLE = "shopsync_app"

if is_postgres:
    admin_engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    test_engine = create_async_engine(
        TEST_DATABASE_URL,
        poolclass=NullPool,
        connect_args={"server_settings": {"role": APP_ROLE}},
    )
else:
    test_engine = create_async_engine(
        TEST_DATABASE_URL,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    admin_engine = test_engine

test_async_session_factory = async_sessionmaker(
    bind=test_engine,
    class_=AsyncSession,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


async def _ensure_app_role() -> None:
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with engine.begin() as conn:
        actual_db = (await conn.execute(text("SELECT current_database()"))).scalar()
        assert actual_db == EXPECTED_TEST_DB_NAME and "test" in actual_db
        await conn.execute(
            text(
                f"""
                DO $$ BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
                        CREATE ROLE {APP_ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS;
                    END IF;
                END $$;
                """
            )
        )
    await engine.dispose()


def pytest_sessionstart(session):
    """Bring the test schema to the latest migration, so tests verify migrations too."""
    if not is_postgres:
        return
    from alembic import command
    from alembic.config import Config

    asyncio.run(_ensure_app_role())
    backend_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    config = Config(os.path.join(backend_root, "alembic.ini"))
    config.set_main_option(
        "script_location", os.path.join(backend_root, "alembic").replace("%", "%%")
    )
    config.attributes["database_url"] = TEST_DATABASE_URL
    command.upgrade(config, "head")


@pytest_asyncio.fixture(scope="function", autouse=True)
async def init_test_db():
    """Ensure clean isolated database state for each test strictly on dedicated test database."""
    if is_postgres:
        async with admin_engine.begin() as conn:
            # RUNTIME SAFETY ASSERTION: verify connected database from PostgreSQL engine
            actual_db = (await conn.execute(text("SELECT current_database();"))).scalar()
            assert actual_db != "shopsync_db", (
                f"FATAL SAFETY ABORT: Connected to development database '{actual_db}'! Refusing destructive operation."
            )
            assert actual_db == EXPECTED_TEST_DB_NAME, (
                f"FATAL SAFETY ABORT: Connected to '{actual_db}', expected test database '{EXPECTED_TEST_DB_NAME}'."
            )
            assert "test" in actual_db.lower(), (
                f"FATAL SAFETY ABORT: Database '{actual_db}' does not have 'test' in its name."
            )

            await conn.execute(
                text(
                    "TRUNCATE TABLE tenant_invitations, sync_logs, customers, orders, products, shopify_stores, tenant_memberships, users, tenants CASCADE;"
                )
            )

        yield

        async with admin_engine.begin() as conn:
            # RUNTIME SAFETY ASSERTION on teardown
            actual_db = (await conn.execute(text("SELECT current_database();"))).scalar()
            assert actual_db != "shopsync_db", (
                f"FATAL SAFETY ABORT: Connected to development database '{actual_db}' on teardown! Refusing destructive operation."
            )
            assert actual_db == EXPECTED_TEST_DB_NAME

            await conn.execute(
                text(
                    "TRUNCATE TABLE tenant_invitations, sync_logs, customers, orders, products, shopify_stores, tenant_memberships, users, tenants CASCADE;"
                )
            )
    else:
        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        yield
        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)


async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
    async with test_async_session_factory() as session:
        try:
            yield session
        finally:
            await session.close()


app.dependency_overrides[get_db] = override_get_db

from app.db import session as db_session
db_session.async_session_factory = test_async_session_factory


@pytest_asyncio.fixture(scope="function")
async def client() -> AsyncGenerator[AsyncClient, None]:
    """Asynchronous HTTP test client bound to FastAPI ASGI app."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
