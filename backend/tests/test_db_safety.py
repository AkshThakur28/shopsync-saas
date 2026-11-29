import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from tests.conftest import validate_and_get_test_database_url, EXPECTED_TEST_DB_NAME
from app.core.config import settings

@pytest.mark.asyncio
async def test_active_session_connected_to_test_db(client):
    """
    Verify that the test database engine and session are connected
    to shopsync_test_db and NEVER shopsync_db.
    """
    from tests.conftest import test_engine
    async with test_engine.connect() as conn:
        db_name = (await conn.execute(text("SELECT current_database();"))).scalar()
        
        # Must be shopsync_test_db
        assert db_name == "shopsync_test_db", f"Expected 'shopsync_test_db', got '{db_name}'"
        assert db_name == EXPECTED_TEST_DB_NAME
        
        # Must NEVER be the development database
        assert db_name != "shopsync_db", "FATAL: Test connected to development database shopsync_db!"
        assert "test" in db_name.lower()


def test_safety_guard_rejects_development_database(monkeypatch):
    """
    Verify that validate_and_get_test_database_url() strictly raises
    RuntimeError if TEST_DATABASE_URL points to shopsync_db.
    """
    dev_url = "postgresql+asyncpg://postgres:secret@localhost:5432/shopsync_db"
    monkeypatch.setattr(settings, "TEST_DATABASE_URL", dev_url)
    monkeypatch.setenv("TEST_DATABASE_URL", dev_url)

    with pytest.raises(RuntimeError) as exc_info:
        validate_and_get_test_database_url()

    error_msg = str(exc_info.value)
    assert "CRITICAL DATABASE SAFETY VIOLATION" in error_msg
    assert "shopsync_db" in error_msg


def test_safety_guard_rejects_missing_test_database_url(monkeypatch):
    """
    Verify that validate_and_get_test_database_url() strictly raises
    RuntimeError if TEST_DATABASE_URL is missing or unset.
    """
    monkeypatch.setattr(settings, "TEST_DATABASE_URL", None)
    monkeypatch.delenv("TEST_DATABASE_URL", raising=False)

    with pytest.raises(RuntimeError) as exc_info:
        validate_and_get_test_database_url()

    error_msg = str(exc_info.value)
    assert "CRITICAL DATABASE SAFETY ABORT" in error_msg
    assert "TEST_DATABASE_URL" in error_msg


def test_safety_guard_rejects_non_test_postgres_name(monkeypatch):
    """
    Verify that validate_and_get_test_database_url() strictly raises
    RuntimeError if PostgreSQL database does not contain 'test' in its name.
    """
    prod_url = "postgresql+asyncpg://postgres:secret@localhost:5432/production_data"
    monkeypatch.setattr(settings, "TEST_DATABASE_URL", prod_url)
    monkeypatch.setenv("TEST_DATABASE_URL", prod_url)

    with pytest.raises(RuntimeError) as exc_info:
        validate_and_get_test_database_url()

    error_msg = str(exc_info.value)
    assert "does not contain 'test'" in error_msg
