# ShopSync backend

Notes for developing the API. For setup see the [root README](../README.md#full-setup), for the design [ARCHITECTURE.md](../ARCHITECTURE.md), for endpoints [API_CONTRACT.md](API_CONTRACT.md), and for testing [TESTING_PLAN.md](../TESTING_PLAN.md).

## Commands

Run in this folder, with the virtual environment active.

```bash
alembic upgrade head                            # apply migrations
alembic revision -m "describe the change"       # new migration
uvicorn app.main:app --reload --port 8000       # run the API
pytest                                          # tests, on shopsync_test_db only
```

| Variable | Role | Used by |
|---|---|---|
| `DATABASE_URL` | `shopsync_app`, restricted | The API |
| `MIGRATION_DATABASE_URL` | Schema owner | Alembic |
| `TEST_DATABASE_URL` | Superuser, `shopsync_test_db` | pytest |

## Layers

| Layer | Responsibility |
|---|---|
| Routes | Input validation, role checks, list filters, response format |
| Services | Business rules and transactions |
| Repositories | Queries. They flush but never commit |

The OAuth callback, the demo store and clearing the history are short enough to be handled, and committed, in their routes. Repositories for tenant data extend `TenantScopedRepository`; those for users, tenants, memberships and invitations do not, because they are needed before a tenant is known.

## Adding a tenant-owned table

1. Model: use `TenantScopedMixin`, and put `tenant_id` in every unique constraint.
2. Repository: extend `TenantScopedRepository`.
3. Migration: create the table, enable **and force** RLS, add the tenant policy, and grant DML to `shopsync_app` (see `0003_enforce_rls.py`).
4. Add the table to `TENANT_TABLES` in `tests/test_rls.py`. A test fails if a model has `tenant_id` but is not listed.

## Using the database outside a request

Bind the session before the first query. Without it, RLS returns no rows:

```python
async with db_session.async_session_factory() as session:
    await set_tenant_rls_context(session, tenant_id)
    ...
```

## Conventions

- Tenant routes depend on `get_current_tenant_id`, which verifies the membership and binds the session. Writes add `require_role([...])`.
- During a synchronization, data is fetched from Shopify before a database session is opened.
- Never log or return tokens or passwords.

## Upgrading an existing database

Databases created before migration `0003` need it for invitation links to work. Run it once, as the schema owner:

```powershell
$env:MIGRATION_DATABASE_URL = "postgresql+asyncpg://postgres:<password>@localhost:5432/shopsync_db"
alembic upgrade head
```

It changes policies and grants only, not data, and is safe to run where RLS was already enabled by hand.
