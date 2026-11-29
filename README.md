# ShopSync

ShopSync is a multi-tenant SaaS application. A business registers, invites its team, connects Shopify stores, synchronizes products, orders and customers, and follows its performance on a dashboard. Each business sees only its own data.

It was built as a technical assignment, *Multi-Tenant SaaS System with Shopify Integration*, with a FastAPI backend, PostgreSQL and a React frontend.

**Contents:** [Reviewing this project](#reviewing-this-project) · [Features](#features) · [Architecture](#architecture-at-a-glance) · [Quick look](#quick-look-no-backend-needed) · [Full setup](#full-setup) · [Guided tour](#guided-tour) · [Shopify](#connecting-a-real-shopify-store) · [Tests](#tests) · [Troubleshooting](#troubleshooting) · [Limitations](#limitations)

---

## Reviewing this project

| If you have | Start with |
|---|---|
| 2 minutes | [Quick look](#quick-look-no-backend-needed): the interface with sample data, no backend |
| 10 minutes | [ARCHITECTURE.md](ARCHITECTURE.md): how a request flows, how tenants are isolated, what was traded off |
| 20 minutes | [Full setup](#full-setup) and the [guided tour](#guided-tour) |

Code that shows the main ideas:

| Topic | File |
|---|---|
| Tenant context for Row-Level Security | [backend/app/db/session.py](backend/app/db/session.py) |
| RLS policies and grants | [backend/alembic/versions/0003_enforce_rls.py](backend/alembic/versions/0003_enforce_rls.py) |
| Authentication, membership and roles | [backend/app/dependencies/auth.py](backend/app/dependencies/auth.py) |
| Shopify OAuth | [backend/app/api/routes/stores.py](backend/app/api/routes/stores.py), [oauth.py](backend/app/integrations/shopify/oauth.py) |
| Pagination, throttling and retries | [backend/app/integrations/shopify/client.py](backend/app/integrations/shopify/client.py) |
| Background synchronization | [backend/app/services/sync_service.py](backend/app/services/sync_service.py) |
| Proof of isolation | [backend/tests/test_rls.py](backend/tests/test_rls.py) |

| Document | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, ER diagram, decisions and trade-offs, assumptions, limitations |
| [backend/API_CONTRACT.md](backend/API_CONTRACT.md) | REST API reference |
| [TESTING_PLAN.md](TESTING_PLAN.md) | Test strategy, test database safety, manual walkthrough |
| [backend/README.md](backend/README.md), [frontend/README.md](frontend/README.md) | Notes for developing each part |

## Features

- **Multi-tenancy.** Isolation is enforced in the application and again by PostgreSQL Row-Level Security, through a database role that cannot bypass it.
- **Teams.** OWNER, ADMIN and MEMBER roles, manual member creation, single-use email invitations, and users who belong to several businesses.
- **Shopify connection.** OAuth with signed state and HMAC verification; access tokens encrypted at rest; read-only scopes.
- **Synchronization.** Products, orders and customers through the Admin GraphQL API, with cursor pagination, rate-limit handling, idempotent writes and partial-failure reporting.
- **Dashboard.** Connected stores, synchronization status, order and revenue metrics, 7- and 14-day trends, and searchable lists.

| | |
|---|---|
| Backend | Python 3.11, FastAPI, SQLAlchemy 2 (async), Alembic, Pydantic |
| Database | PostgreSQL 15+ |
| Security | JWT, Argon2id, Fernet |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Recharts |
| Integrations | Shopify OAuth and Admin GraphQL API 2026-10, SMTP |

## Architecture at a glance

```mermaid
flowchart LR
    UI["React SPA"] -->|JWT| API["FastAPI<br/>authentication + roles"]
    API --> SVC["Services"] --> REPO["Tenant-scoped<br/>repositories"]
    REPO --> RLS{{"Row-Level<br/>Security"}} --> PG[("PostgreSQL")]
    API -->|OAuth| SH["Shopify"]
    API -->|BackgroundTasks| SYNC["Sync task"] -->|GraphQL| SH
    SYNC --> REPO
```

A request is authenticated, its user's membership is checked in the database, and the database session is bound to that tenant. Every query is then filtered by the repository *and* by PostgreSQL. [ARCHITECTURE.md](ARCHITECTURE.md) explains each step.

---

## Quick look (no backend needed)

Sample mode runs the interface on built-in data. It needs only Node.js 22.12 or newer.

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:3000. A banner marks the data as sample data. Changes last until you reload, and sample data is never mixed with live data.

| To explore | You need |
|---|---|
| The interface | Sample mode |
| Registration, roles, isolation, synchronization and dashboard | [Full setup](#full-setup), using the built-in demo store |
| A real Shopify store | Full setup and [Shopify app credentials](#connecting-a-real-shopify-store) |

---

## Full setup

**Prerequisites:** Python 3.11 · Node.js 22.12 or newer · PostgreSQL 15 or newer, or Docker

The commands below work in PowerShell and in a Unix shell unless both are shown.

### 1. Database

`backend/scripts/init_local_db.sql` creates two databases, `shopsync_db` (development) and `shopsync_test_db` (tests), and the restricted role `shopsync_app` that the API connects as.

**Option A: Docker.** The script runs on first start. The superuser is `postgres` with password `postgres`.

```bash
cd backend
docker compose up -d
```

**Option B: existing PostgreSQL server.** You are asked for the superuser's password.

```bash
cd backend
psql -U postgres -h localhost -f scripts/init_local_db.sql
```

On Windows, `psql` is often not on the PATH. Use its full path, for example `& "C:\Program Files\PostgreSQL\17\bin\psql.exe"`.

> **Why two roles?** PostgreSQL does not apply Row-Level Security to superusers. Migrations run as the superuser, and the API runs as `shopsync_app`, so the policies always apply to it.

### 2. Backend

Run these in a terminal in the `backend` folder.

```powershell
# Windows PowerShell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env
```

```bash
# macOS / Linux
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env`:

| Variable | Value |
|---|---|
| `SECRET_KEY` | Output of `python -c "import secrets; print(secrets.token_urlsafe(32))"` |
| `SHOPIFY_ENCRYPTION_KEY` | Output of `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `DATABASE_URL` | Connects as `shopsync_app`. The example matches the setup script |
| `MIGRATION_DATABASE_URL` | Your PostgreSQL superuser and password. Used only by Alembic |
| `TEST_DATABASE_URL` | The same superuser, database `shopsync_test_db`. Used only by tests |

With Docker, the three URLs in the example already match. The remaining variables are optional and explained in the file.

Create the tables and policies, then start the API:

```bash
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Check that it works: http://localhost:8000/health returns `"status": "healthy"`. The log should contain no warning about Row-Level Security.

| | |
|---|---|
| Swagger UI | http://localhost:8000/docs |
| ReDoc | http://localhost:8000/redoc |
| OpenAPI document | http://localhost:8000/api/v1/openapi.json |

### 3. Frontend

Run these in a second terminal in the `frontend` folder.

```bash
npm install
cp .env.example .env
```

Set `VITE_DATA_MODE=api` in `frontend/.env`, then:

```bash
npm run dev
```

Open http://localhost:3000 and register a business. There are no predefined accounts.

---

## Guided tour

About ten minutes, without a Shopify account. [TESTING_PLAN.md](TESTING_PLAN.md#4-manual-walkthrough) has the full walkthrough with expected results.

1. **Register** a business. You become its OWNER and land on an empty dashboard.
2. **Connect a store:** *Stores → Connect Shopify → Connect the demo sandbox store*.
3. **Synchronize:** click *Sync* on the store, then open *Synchronization*. The run finishes with 3 products, 3 orders and 2 customers.
4. **Explore** the dashboard, products, orders and customers. Sync again: the counts do not change, because writes are idempotent.
5. **Roles:** in *Team Members*, add a MEMBER. Sign in as them in a private window. Connecting, syncing and team management are gone, and the API refuses them too.
6. **Revocation:** remove that member while they are signed in. Their next request is refused.
7. **Isolation:** register a second business in another private window. It is empty, and requesting the first one's record IDs returns 404.

## Connecting a real Shopify store

1. Create an app in the Shopify Partner or Dev Dashboard.
2. Set its URL to `http://localhost:8000` and its allowed redirection URL to `http://localhost:8000/api/v1/stores/shopify/callback`.
3. Request the scopes `read_products`, `read_orders` and `read_customers`. Customer data also requires Shopify's Protected Customer Data access.
4. Set `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` in `backend/.env`, and restart the API.
5. In ShopSync, choose *Stores → Connect Shopify*, enter `your-store.myshopify.com`, and approve access in Shopify. You return to the Stores page.

ShopSync only reads from Shopify. Without the additional `read_all_orders` scope, Shopify returns the last 60 days of orders.

**Email invitations** need the `SMTP_*` variables. Without them, members can be added manually.

## Tests

```bash
cd backend
pytest
```

```bash
cd frontend
npm test
npm run lint
npm run build
```

The backend tests run only against `shopsync_test_db`, and stop before doing anything if they are pointed at the development database. They connect with the restricted role, so Row-Level Security is active while they run. Details are in [TESTING_PLAN.md](TESTING_PLAN.md).

## Troubleshooting

| Symptom | Cause and solution |
|---|---|
| `must be owner of table …` during `alembic upgrade` | Alembic connected as `shopsync_app`. Set `MIGRATION_DATABASE_URL` to the superuser |
| Warning: *connects with a role that bypasses Row-Level Security* | `DATABASE_URL` uses a superuser. Use `shopsync_app` |
| `permission denied for table …` | The role was created after the migration. Run `alembic downgrade 0002_invitations`, then `alembic upgrade head`, to grant access again |
| Warning: *SECRET_KEY is not set: using a temporary key* | Set it in `backend/.env`; otherwise sessions end at every restart |
| Changes to `.env` have no effect | Restart the API or the Vite server |
| Browser cannot reach the API | Check that port 8000 is running, and that `FRONTEND_ORIGINS` contains the address you opened |
| *Shopify app credentials are not configured* | Expected without credentials. Use the demo sandbox store |
| `role "shopsync_app" already exists` from the setup script | Harmless: the script was run before |
| Interface shows sample data | Set `VITE_DATA_MODE=api` in `frontend/.env` and restart `npm run dev` |

## Limitations

ShopSync implements the assignment's scope. It is not presented as production-ready. The main boundaries are:

- Synchronization is started manually and always reads everything. Webhooks and schedules are not implemented.
- Background jobs run inside the API process and do not survive a restart.
- Amounts in different currencies are never converted. "High spend (1k+)" is a nominal threshold.
- Orders are stored as totals, without line items, shipping or tax.
- Rate limiting of the API, password reset, two-factor authentication and email verification are not implemented.

[ARCHITECTURE.md](ARCHITECTURE.md#12-limitations-and-next-steps) lists all of them with their effect and the next step, next to the [assumptions](ARCHITECTURE.md#11-assumptions) made.

## Repository layout

```
backend/
  app/
    api/routes/            HTTP endpoints
    core/                  configuration, security, encryption, logging
    db/                    engine, sessions, RLS tenant context
    dependencies/          authentication, membership and role checks
    integrations/shopify/  OAuth, GraphQL client, normalization
    middleware/            request context, error handling
    models/                SQLAlchemy models
    repositories/          tenant-scoped queries
    schemas/               request and response models
    services/              business logic
  alembic/versions/        migrations, including RLS policies
  scripts/                 local database setup
  tests/
frontend/
  src/                     pages, components, context, services, utilities, types
```
