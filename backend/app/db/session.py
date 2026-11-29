from typing import AsyncGenerator
from sqlalchemy import event, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, SessionTransaction
from app.core.config import settings

# Configure async engine
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DATABASE_ECHO,
    pool_pre_ping=True,
    connect_args=connect_args,
)

async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)

# Key in Session.info holding {postgres setting name: value} for this session.
_RLS_SETTINGS = "rls_settings"
_TENANT_SETTING = "app.current_tenant_id"
_INVITATION_SETTING = "app.invitation_token_hash"

# is_local=true scopes the value to the current transaction, so it can never leak
# to another request through the connection pool.
_SET_CONFIG = text("SELECT set_config(:name, :value, true)")


@event.listens_for(Session, "after_begin")
def _apply_rls_settings(
    session: Session, transaction: SessionTransaction, connection: Connection
) -> None:
    """
    Re-apply the session's RLS settings at the start of every transaction.

    The settings are transaction-local, so without this hook the tenant context
    would silently disappear after the first commit or rollback and every later
    statement in the same session would see zero rows.
    """
    if connection.dialect.name != "postgresql":
        return
    for name, value in session.info.get(_RLS_SETTINGS, {}).items():
        connection.execute(_SET_CONFIG, {"name": name, "value": value})


async def _bind_rls_setting(session: AsyncSession, name: str, value: str) -> None:
    bound = session.info.setdefault(_RLS_SETTINGS, {})
    current = bound.get(name)
    if current == value:
        return
    if current is not None:
        raise RuntimeError(f"Session is already bound to a different value for {name}")
    bound[name] = value
    # A transaction may already be open (after_begin has passed), so set it now too.
    # Errors propagate on purpose: continuing without a tenant context is not safe.
    if session.in_transaction() and session.bind.dialect.name == "postgresql":
        await session.execute(_SET_CONFIG, {"name": name, "value": value})


async def set_tenant_rls_context(session: AsyncSession, tenant_id: str) -> None:
    """
    Bind a session to one tenant for PostgreSQL Row-Level Security.

    The binding lasts for the life of the session and cannot be switched to
    another tenant. It is a no-op on SQLite, which has no RLS.
    """
    if not tenant_id:
        raise ValueError("A tenant_id is required to set the RLS context")
    await _bind_rls_setting(session, _TENANT_SETTING, tenant_id)


async def set_invitation_rls_context(session: AsyncSession, token_hash: str) -> None:
    """Allow this session to SELECT only the invitation matching the token hash."""
    await _bind_rls_setting(session, _INVITATION_SETTING, token_hash)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Dependency that yields a database session and safely cleans it up."""
    async with async_session_factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
