"""0003_enforce_rls

Makes PostgreSQL Row-Level Security part of the versioned schema instead of a
manual step:

* ENABLE + FORCE RLS and (re)create the tenant policy on every tenant-owned table.
* Add a narrow SELECT policy so the public invitation endpoints, which have no
  tenant yet, can see exactly one row: the one whose token hash they present.
* Grant DML to the restricted ``shopsync_app`` role when that role exists.

Every statement is idempotent, so the migration is safe on databases where some
of this was already applied by hand. It changes no data.

Revision ID: 0003_enforce_rls
Revises: 0002_invitations
Create Date: 2026-11-29 22:00:00.000000

"""
from typing import Sequence, Union
from alembic import op

revision: str = '0003_enforce_rls'
down_revision: Union[str, None] = '0002_invitations'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APP_ROLE = 'shopsync_app'

TENANT_TABLES = [
    'shopify_stores',
    'products',
    'orders',
    'customers',
    'sync_logs',
    'tenant_invitations',
]

# Identity tables are read before a tenant is known (login, registration), so
# they are protected by application code rather than RLS.
IDENTITY_TABLES = ['tenants', 'users', 'tenant_memberships']

TENANT_MATCH = "tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')"
TOKEN_MATCH = "token_hash = NULLIF(current_setting('app.invitation_token_hash', true), '')"


def upgrade() -> None:
    if op.get_bind().dialect.name != 'postgresql':
        return

    for table in TENANT_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} FOR ALL "
            f"USING ({TENANT_MATCH}) WITH CHECK ({TENANT_MATCH})"
        )

    op.execute("DROP POLICY IF EXISTS tenant_invitations_token_lookup ON tenant_invitations")
    op.execute(
        "CREATE POLICY tenant_invitations_token_lookup ON tenant_invitations "
        f"FOR SELECT USING ({TOKEN_MATCH})"
    )

    tables = ', '.join(IDENTITY_TABLES + TENANT_TABLES)
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
                GRANT USAGE ON SCHEMA public TO {APP_ROLE};
                GRANT SELECT, INSERT, UPDATE, DELETE ON {tables} TO {APP_ROLE};
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    if op.get_bind().dialect.name != 'postgresql':
        return
    op.execute("DROP POLICY IF EXISTS tenant_invitations_token_lookup ON tenant_invitations")
    # RLS itself stays enabled: 0001/0002 already enabled it on these tables.
    for table in TENANT_TABLES:
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
