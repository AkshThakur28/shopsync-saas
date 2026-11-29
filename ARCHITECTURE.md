# ShopSync — Architecture

How ShopSync works, why it was built this way, and where its limits are. It describes the system as implemented; file paths are given so that statements can be checked in the code.

Setup is in [README.md](README.md), endpoints in [backend/API_CONTRACT.md](backend/API_CONTRACT.md), testing in [TESTING_PLAN.md](TESTING_PLAN.md).

1. [System overview](#1-system-overview)
2. [Request lifecycle](#2-request-lifecycle)
3. [Authentication](#3-authentication)
4. [Multi-tenancy and data isolation](#4-multi-tenancy-and-data-isolation)
5. [Roles and permissions](#5-roles-and-permissions)
6. [Shopify connection and token encryption](#6-shopify-connection-and-token-encryption)
7. [Synchronization](#7-synchronization)
8. [Frontend](#8-frontend)
9. [Database schema](#9-database-schema)
10. [Technical decisions and trade-offs](#10-technical-decisions-and-trade-offs)
11. [Assumptions](#11-assumptions)
12. [Limitations and next steps](#12-limitations-and-next-steps)

**Terms.** A *tenant* is one business, called *workspace* in the interface. A *membership* links a user to a tenant with a role. A *store* is a connected Shopify shop.

---

## 1. System overview

```mermaid
flowchart TB
    subgraph Browser
        UI["React + TypeScript SPA<br/>pages, AuthContext, service layer"]
    end

    subgraph API["FastAPI process"]
        MW["Middleware<br/>CORS, request ID, tenant in logs"]
        AUTH["Dependencies<br/>JWT → user → active membership → role"]
        ROUTES["Routes /api/v1"]
        SVC["Services<br/>auth, tenant, store, sync, dashboard, email"]
        REPO["Tenant-scoped repositories<br/>WHERE tenant_id = :tenant"]
        SESSION["DB session<br/>sets app.current_tenant_id per transaction"]
        BG["BackgroundTasks<br/>sync worker"]
        OAUTH["Shopify OAuth<br/>signed state, HMAC"]
        GQL["Shopify GraphQL client<br/>pagination, retries"]
        ENC["Fernet encryption"]
    end

    subgraph PG["PostgreSQL (role: shopsync_app, no BYPASSRLS)"]
        RLS{{"Row-Level Security, FORCED<br/>tenant_id = app.current_tenant_id"}}
        DATA[("shopify_stores, products, orders,<br/>customers, sync_logs, tenant_invitations")]
        IDENT[("tenants, users, tenant_memberships<br/>(no RLS: read before a tenant is known)")]
    end

    SHOPIFY["Shopify<br/>OAuth + Admin GraphQL 2026-10"]
    SMTP["SMTP server"]

    UI -- "JSON, Bearer JWT" --> MW --> AUTH --> ROUTES --> SVC --> REPO --> SESSION
    AUTH --> IDENT
    SESSION --> RLS --> DATA
    ROUTES -- "202 Accepted" --> BG
    BG --> GQL --> SHOPIFY
    BG --> REPO
    ROUTES --> OAUTH --> SHOPIFY
    OAUTH --> ENC --> REPO
    ENC -. "decrypt token" .-> GQL
    SVC --> SMTP
```

| Layer | Location | Responsibility |
|---|---|---|
| Routes | `backend/app/api/routes` | HTTP, validation, list filters |
| Dependencies | `backend/app/dependencies` | Authentication, membership, role checks, tenant binding |
| Services | `backend/app/services` | Business rules and transactions |
| Repositories | `backend/app/repositories` | Queries. Those for tenant data are always scoped to one tenant |
| Models / migrations | `backend/app/models`, `backend/alembic` | Schema, RLS policies, grants |
| Integration | `backend/app/integrations/shopify` | OAuth, GraphQL client, type normalization |
| Frontend services | `frontend/src/services` | API calls and mapping to UI types; sample mode |

## 2. Request lifecycle

Example: `GET /api/v1/orders`.

```mermaid
sequenceDiagram
    participant UI as React
    participant D as Dependencies
    participant R as Route and repository
    participant S as DB session
    participant PG as PostgreSQL

    UI->>D: Request with Bearer JWT
    D->>D: Verify signature and expiry
    D->>PG: Load user and membership
    Note over D: 403 if the membership or tenant is not active
    D->>S: Bind session to the tenant
    D->>R: tenant_id
    R->>S: SELECT orders WHERE tenant_id = ...
    S->>PG: Set tenant for this transaction, then run the query
    PG->>PG: RLS policy filters again
    PG-->>R: Rows of this tenant only
    R-->>UI: JSON response
```

1. **Middleware** assigns a request ID, returned as `X-Request-ID`, and adds the request and tenant IDs to every log line.
2. **`get_current_user`** verifies the token and loads the user.
3. **`get_current_membership`** requires an active membership of an active tenant, read from the database.
4. **`get_current_tenant_id`** binds the request's database session to that tenant.
5. **`require_role`**, on endpoints restricted by role, checks the role stored in the membership.
6. The **service or repository** runs its queries, which RLS filters again.
7. **Exception handlers** return one error format. Unexpected errors are logged with a stack trace and returned without internal details.

Two endpoints differ: `/auth/logout` needs only a valid user, and `/auth/switch-tenant` checks membership of the *target* tenant.

## 3. Authentication

**Passwords** are hashed with Argon2id (64 MB of memory, 2 iterations). Sign-in performs the same work for unknown addresses, so its response time does not reveal which accounts exist.

**Access tokens** are JWTs signed with HS256, valid for 24 hours by default. They contain the user, the tenant and the role.

**The database has the final say.** The token states who the user is and for which tenant. The membership is read from the database on every request, and the role comes from there, never from the token. Removing or demoting someone therefore takes effect on their next request, even though their token has not expired.

**Several tenants.** A token is valid for one tenant. `/auth/switch-tenant` issues another after checking the membership.

**Invitations** use a random 256-bit token. Only its SHA-256 hash is stored, so a database leak reveals no usable links. An invitation expires after 48 hours and works once: acceptance locks the row with `SELECT … FOR UPDATE`, so of two simultaneous attempts the second waits and is then refused. For an address that already has an account, the existing password must be confirmed, and the account itself is not changed.

Code (in `backend/`): `app/core/security.py`, `app/dependencies/auth.py`, `app/services/auth_service.py`, `app/services/tenant_service.py`.

## 4. Multi-tenancy and data isolation

All tenants share one database and one schema. Every tenant-owned row has a `tenant_id`. Four controls protect it:

| Control | What it prevents |
|---|---|
| **Verified membership** on each request | Using a token for a tenant the user never joined, or has left |
| **Tenant-scoped repositories** | A forgotten filter. `TenantScopedRepository` cannot be created without a tenant, filters every read, and overrides `tenant_id` on insert |
| **Forced Row-Level Security** | Mistakes in application code. A query without a filter returns only the current tenant's rows, and writing another tenant's row fails |
| **Restricted database role** | Bypassing RLS. Superusers are exempt from it, so the API connects as `shopsync_app`. At startup it checks its own role: it warns in development and refuses to run in production |

A record of another tenant returns 404, exactly like one that does not exist, so identifiers cannot be probed.

### How Row-Level Security works here

Each tenant-owned table has a policy like this one, created by migration `0003`:

```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

CREATE POLICY orders_tenant_isolation ON orders FOR ALL
  USING      (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''));
```

`USING` decides which rows are visible, and `WITH CHECK` which rows may be written. If no tenant is set, the comparison is never true: **the default is no rows**.

The API supplies the setting in `backend/app/db/session.py` (shortened):

```python
@event.listens_for(Session, "after_begin")
def _apply_rls_settings(session, transaction, connection):
    for name, value in session.info.get("rls_settings", {}).items():
        # is_local = true: the value ends with the transaction
        connection.execute(
            text("SELECT set_config(:name, :value, true)"),
            {"name": name, "value": value},
        )
```

- **Transaction-local.** The value ends with the transaction, so it cannot leak to another request through the connection pool.
- **Re-applied at every transaction start.** A transaction-local value is lost on commit. Without the listener, everything after the first commit in a session would see no rows.
- **Bound once.** A session cannot be switched to a second tenant.

Requests, background synchronization and the OAuth callback all bind their sessions with the same function, `set_tenant_rls_context`.

### Special cases

- **Invitations** are opened before the visitor has a tenant. A second policy, for `SELECT` only, exposes the single row whose `token_hash` matches `app.invitation_token_hash`. The API learns the tenant from it, binds the session, and continues under the normal policy.
- **`tenants`, `users` and `tenant_memberships`** are not under RLS. Sign-in must read them before a tenant is known, and one user may belong to several tenants. Application code protects them.

[`tests/test_rls.py`](backend/tests/test_rls.py) runs unfiltered queries as `shopsync_app` to prove that the database isolates tenants on its own.

## 5. Roles and permissions

| Action | OWNER | ADMIN | MEMBER |
|---|:---:|:---:|:---:|
| View dashboard, stores, products, orders, customers, sync history, team | ✓ | ✓ | ✓ |
| Connect / disconnect stores, run syncs, clear sync history | ✓ | ✓ | — |
| Add, edit, remove MEMBER | ✓ | ✓ | — |
| Add, edit, remove ADMIN | ✓ | — | — |
| Change roles | ✓ | — | — |
| Invite by email | any role | MEMBER | — |

Nobody can remove themselves or an OWNER, or edit another OWNER, and an OWNER cannot demote themselves. A tenant therefore always keeps an owner.

Roles are enforced by `require_role` and by the rules in `tenant_service.py`. The frontend mirrors them to hide unavailable controls, but is never relied on.

## 6. Shopify connection and token encryption

### OAuth flow

```mermaid
sequenceDiagram
    actor M as Merchant (OWNER/ADMIN)
    participant UI as React
    participant API as FastAPI
    participant S as Shopify
    participant DB as PostgreSQL

    M->>UI: Enter store domain
    UI->>API: POST /stores/shopify/connect
    API->>API: Check role, validate *.myshopify.com
    API-->>UI: Authorization URL + signed state (10 min)
    UI->>S: Redirect to consent screen
    S->>API: GET /stores/shopify/callback (code, state, hmac)
    API->>API: 1. HMAC-SHA256 over the query, constant time
    API->>API: 2. State signature, expiry, purpose, shop match
    API->>DB: 3. User still OWNER/ADMIN of that tenant?
    API->>S: 4. Exchange code for access token
    API->>DB: 5. Bind tenant, store Fernet-encrypted token
    API-->>UI: Redirect to /stores?shopify_status=connected
```

- **State** protects against forged callbacks. It is a signed token holding the tenant, user, shop, a nonce and a `purpose`, which prevents an access token from being used as state. It needs no server-side storage.
- **HMAC** proves that the callback's parameters come from Shopify. Verification fails if no client secret is configured.
- **Permission is checked twice:** when the flow starts and when Shopify returns.
- **Domains** must match `*.myshopify.com`, so the server never sends requests to an arbitrary host.

### Access token encryption

| Step | What happens |
|---|---|
| Store | The token is encrypted with Fernet (AES-128-CBC with HMAC-SHA256) before it reaches the database |
| Use | It is decrypted in memory when a synchronization starts, and sent to Shopify only in the `X-Shopify-Access-Token` header |
| Expose | It appears in no API response |
| Disconnect | The stored token is erased. Synchronized data is kept, and the app stays installed in Shopify until the merchant removes it |

The key comes from `SHOPIFY_ENCRYPTION_KEY`. There is no built-in default: without a key, production refuses to start, and development uses a random one that lasts until the restart. The same applies to `SECRET_KEY`.

## 7. Synchronization

An OWNER or ADMIN starts a synchronization for one store, covering one resource or all of them. The request returns at once; the work continues in a background task.

```mermaid
sequenceDiagram
    actor U as OWNER/ADMIN
    participant API as FastAPI
    participant DB as PostgreSQL
    participant BG as BackgroundTask
    participant S as Shopify GraphQL

    U->>API: POST /sync/stores/{id}
    API->>DB: Lock store row, close stale runs
    alt a run is already in progress
        API-->>U: 409 Conflict
    else
        API->>DB: Insert sync_log IN_PROGRESS, commit
        API-->>U: 202 Accepted
        API->>BG: Start task
        loop products, orders, customers
            BG->>S: Fetch every page (cursor, 50 per page)
            S-->>BG: Nodes, or throttled → wait and retry
            BG->>DB: Upsert all in one tenant-bound transaction
        end
        BG->>DB: SUCCESS / PARTIAL / FAILED, counts, errors
    end
```

- **Partial failure.** Each resource has its own transaction. If customer access is denied, for example, products and orders are kept, the run is `PARTIAL`, and the failing resource is recorded with its error.
- **Tenant context.** The task opens its own sessions, and binds each one to the tenant before its first query.
- **Idempotency.** Rows are matched on `(tenant_id, shopify_*_id)` and updated or inserted, backed by unique constraints. Repeating a synchronization creates no duplicates. Locking the store row ensures that only one run per store is active.
- **Pagination** follows `endCursor` until `hasNextPage` is false, and stops with an error if a cursor does not advance.
- **Retries** (up to 4 attempts): GraphQL `THROTTLED`, HTTP 429, HTTP 5xx and network errors. The wait comes from the query cost and restore rate, from `Retry-After`, or from exponential backoff, plus jitter. Authentication and permission errors fail immediately.
- **Interrupted runs.** Tasks live in the API process. A run left `IN_PROGRESS` by a restart stops blocking after 30 minutes and is marked `FAILED`.
- **Dates and currency.** Metrics use the date an order was placed in Shopify, not the date it was synchronized. Amounts in different currencies are never added together.

| Status | Meaning |
|---|---|
| `IN_PROGRESS` | The background task is running |
| `SUCCESS` | Every requested resource was stored |
| `PARTIAL` | Some resources were stored, others failed |
| `FAILED` | No requested resource was stored, or the run was interrupted |

## 8. Frontend

A React single-page application without a separate state library.

| Part (in `frontend/src`) | Responsibility |
|---|---|
| `services/api.ts` | HTTP requests, token header, one error type, session expiry |
| `services/*.service.ts` | One module per resource. Maps API responses to interface types, and implements sample mode |
| `context/AuthContext.tsx` | Session, workspace switching, live or sample mode |
| `utils/permissions.ts` | The role rules, used to show or hide controls |
| `pages/` | One component per screen |

In live mode, values the API does not provide are shown as "—", and failed requests as errors with a retry rather than as zeros. Switching workspace requests a new token and remounts the page, so nothing from the previous tenant stays on screen.

## 9. Database schema

The diagram matches the SQLAlchemy models and migrations `0001` to `0003`. IDs are UUIDs stored as `VARCHAR(36)`. Every table also has `created_at` and `updated_at`.

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_MEMBERSHIPS : has
    USERS ||--o{ TENANT_MEMBERSHIPS : has
    TENANTS ||--o{ TENANT_INVITATIONS : issues
    USERS |o--o{ TENANT_INVITATIONS : "invited by"
    TENANTS ||--o{ SHOPIFY_STORES : owns
    TENANTS ||--o{ PRODUCTS : owns
    TENANTS ||--o{ ORDERS : owns
    TENANTS ||--o{ CUSTOMERS : owns
    TENANTS ||--o{ SYNC_LOGS : owns
    SHOPIFY_STORES ||--o{ PRODUCTS : contains
    SHOPIFY_STORES ||--o{ ORDERS : contains
    SHOPIFY_STORES ||--o{ CUSTOMERS : contains
    SHOPIFY_STORES ||--o{ SYNC_LOGS : "synced by"

    TENANTS {
        varchar id PK
        varchar name
        varchar slug UK
        varchar status "ACTIVE or SUSPENDED"
    }
    USERS {
        varchar id PK
        varchar email UK
        varchar hashed_password "Argon2id"
        varchar full_name
        boolean is_active
    }
    TENANT_MEMBERSHIPS {
        varchar id PK
        varchar tenant_id FK
        varchar user_id FK
        varchar role "OWNER, ADMIN, MEMBER"
        boolean is_active
    }
    TENANT_INVITATIONS {
        varchar id PK
        varchar tenant_id FK
        varchar invited_by_user_id FK "nullable, SET NULL"
        varchar email
        varchar role
        varchar token_hash "SHA-256"
        timestamptz expires_at
        timestamptz accepted_at "nullable"
    }
    SHOPIFY_STORES {
        varchar id PK
        varchar tenant_id FK
        varchar shop_domain
        varchar access_token_encrypted "Fernet, empty when disconnected"
        varchar scope
        boolean is_active
        boolean is_demo
        timestamptz installed_at
        timestamptz uninstalled_at
    }
    PRODUCTS {
        varchar id PK
        varchar tenant_id FK
        varchar store_id FK
        varchar shopify_product_id
        varchar title
        varchar handle
        varchar vendor
        varchar product_type
        varchar status
        integer variants_count
        json raw_data
    }
    ORDERS {
        varchar id PK
        varchar tenant_id FK
        varchar store_id FK
        varchar shopify_order_id
        varchar order_number
        varchar email
        numeric total_price "12,2"
        varchar currency
        varchar financial_status
        varchar fulfillment_status
        json raw_data
    }
    CUSTOMERS {
        varchar id PK
        varchar tenant_id FK
        varchar store_id FK
        varchar shopify_customer_id
        varchar first_name
        varchar last_name
        varchar email
        varchar phone
        integer orders_count
        numeric total_spent "12,2"
        json raw_data
    }
    SYNC_LOGS {
        varchar id PK
        varchar tenant_id FK
        varchar store_id FK
        varchar resource_type "ALL, PRODUCTS, ORDERS, CUSTOMERS"
        varchar status "PENDING, IN_PROGRESS, SUCCESS, PARTIAL, FAILED"
        integer items_synced
        text error_message
        timestamptz started_at
        timestamptz completed_at
    }
```

| Table | Unique constraint |
|---|---|
| `tenants` | `slug` |
| `users` | `email` |
| `tenant_memberships` | `(tenant_id, user_id)` |
| `shopify_stores` | `(tenant_id, shop_domain)` |
| `products` / `orders` / `customers` | `(tenant_id, shopify_<resource>_id)` |

Foreign keys are `ON DELETE CASCADE`, except `invited_by_user_id`, which is set to null. Foreign keys to tenants and stores, Shopify IDs, shop domains, tenant slugs, account and invitation emails, and token hashes are indexed.

`raw_data` keeps the record as Shopify returned it. It supplies values that have no column of their own, such as product prices and the date an order was placed.

## 10. Technical decisions and trade-offs

### Tenancy and data

| Decision | Why | Trade-off and alternative |
|---|---|---|
| **Shared schema with RLS** | One migration path, inexpensive onboarding, and isolation enforced by the database | A schema or database per tenant isolates further, but multiplies migrations and connections |
| **PostgreSQL** | Row-Level Security, row locks and JSON in one database | SQLite runs for a quick look, without RLS |
| **Tenant-scoped repositories** | Isolation is the default in code, and works without RLS | Repeats what RLS does, on purpose: two controls must fail together before data leaks |
| **Offset pagination in the API** | Page numbers suit tables. Ordering has a unique tie-breaker, so rows are not repeated or skipped | Slows down on very deep pages |

### Application

| Decision | Why | Trade-off and alternative |
|---|---|---|
| **FastAPI** | Async I/O suits an API that waits on Shopify and PostgreSQL. Typed validation and OpenAPI are included | Django offers more built in, such as an admin interface |
| **Async SQLAlchemy 2** | One event loop from HTTP to database. Session events give a single place to set the RLS context | Relations must be loaded explicitly; implicit lazy loading is not available |
| **BackgroundTasks** | No broker to run, and sufficient for one process | Not durable or distributed. A queue such as Celery or Dramatiq is the next step |

### Security

| Decision | Why | Trade-off and alternative |
|---|---|---|
| **JWT access tokens** | Simple and stateless for a single-page application | Cannot be revoked early, so membership is checked in the database on each request. Refresh tokens would allow shorter lifetimes |
| **Argon2id** | Memory-hard, which makes large-scale guessing expensive | Uses more memory per sign-in than bcrypt |
| **Fernet** | Authenticated encryption with few ways to misuse it | One key, without rotation. `MultiFernet` or a key management service would add it |
| **Hashed invitation tokens with a row lock** | A database leak reveals no usable links, and acceptance stays single-use under concurrency | A lost link cannot be shown again |

### Shopify

| Decision | Why | Trade-off and alternative |
|---|---|---|
| **OAuth authorization code flow** | Merchants approve read-only scopes, and no credentials are shared by hand | Needs a Shopify app. The demo store covers evaluation without one |
| **Admin GraphQL API** | Requests only the needed fields, and reports the cost of each query | Throttling depends on query cost, not only on the number of requests |
| **Cursor pagination** | Stable while data changes, and the method GraphQL connections provide | Cannot jump to a page |
| **Query cost or `Retry-After`, then exponential backoff, with jitter** | Waits as long as Shopify asks, and avoids retrying in step | Limited to 4 attempts, so a run cannot wait forever |

## 11. Assumptions

- A user may belong to several tenants. A token is scoped to one; `/auth/switch-tenant` issues another.
- An invitation adds a membership. It never changes the password of an existing account.
- A tenant administrator may reset the password of a member who belongs only to that tenant.
- Shopify access is read-only. ShopSync never writes to a store.
- The same Shopify store may be connected by two tenants; each keeps its own copy.

## 12. Limitations and next steps

The assignment's scope is implemented and tested. The boundaries below kept it focused, or are what a production deployment would need next.

### Shopify and data

| Limitation | Effect | Next step |
|---|---|---|
| Synchronization is manual and reads everything | Data is as recent as the last run | Webhooks and scheduled, incremental runs |
| Records deleted in Shopify are kept | Counts can exceed Shopify's | Reconciliation or delete webhooks |
| No `read_all_orders` scope | Shopify returns the last 60 days of orders | Request the scope |
| Customer data needs Protected Customer Data access | Without it, Shopify can refuse the customers. The run is then `PARTIAL` | Request access for the app |
| Orders are stored as totals | No line items, shipping or tax | Extend the query and schema |
| `total_spent` has no normalized currency | "High spend (1k+)" compares nominal amounts. The currency is shown when Shopify reports it | Store the currency and convert |
| Dashboard revenue is gross, in the most used currency | Refunds are not subtracted. The API lists other currencies separately | Net revenue and conversion |
| A resource is held in memory and written row by row | Suits small and medium catalogs | Stream pages and write in bulk |

### Operations

| Limitation | Effect | Next step |
|---|---|---|
| Background tasks run in the API process | A restart interrupts a run. Once 30 minutes old, it is marked `FAILED` when the next run is started | Durable job queue |
| No rate limiting or sign-in lockout | Password guessing is slowed only by Argon2id | Limits at the proxy or in the API |
| Encryption keys are read from the environment | No rotation | Key management service |

### Security

| Limitation | Effect | Next step |
|---|---|---|
| Tokens cannot be revoked | Removing a member works at once, but changing a password does not end other sessions | Short-lived tokens with refresh, or a token version |
| The token is kept in browser storage | A cross-site scripting flaw could read it | HttpOnly cookies. The frontend has preparatory code; the backend does not support them |
| OAuth state is not tied to the browser or stored for single use | It is signed and valid for 10 minutes, and Shopify's code works once | Bind it to a cookie |
| Email addresses are not verified | An address can be registered or changed without proof of ownership | Verification emails |

### Product

| Limitation | Next step |
|---|---|
| No password reset or two-factor authentication. Settings shows 2FA as unavailable | Add both flows |
| Workspace details are read-only | Add an update endpoint |
| Invitations cannot be listed, resent or revoked in the interface | Add management screens |
| Notifications are illustrative and appear only in sample mode | Connect them to synchronization events |
