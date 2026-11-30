# ShopSync — Testing

1. [What is tested](#1-what-is-tested)
2. [Development and test databases](#2-development-and-test-databases)
3. [Running the automated tests](#3-running-the-automated-tests)
4. [Manual walkthrough](#4-manual-walkthrough)

Setup is described in [README.md](README.md).

## 1. What is tested

| Level | Tool | Focus |
|---|---|---|
| Backend | pytest, against a real PostgreSQL | API behaviour, isolation, roles, synchronization, security |
| Frontend | Node test runner | Data mapping, error handling, permissions, validation, synchronization controls |
| Interface | [Manual walkthrough](#4-manual-walkthrough) | Complete flows in the browser |

Shopify and SMTP are replaced by mocks. No test contacts an external service. There are no automated browser tests.

### Backend suites

| Suite | Covers |
|---|---|
| `test_rls` | Unfiltered queries and cross-tenant writes are stopped by the database; the tenant context survives commits; every tenant table is covered |
| `test_tenant_isolation` | Cross-tenant requests through the API return 404 or nothing |
| `test_hardening` | Removed members and suspended tenants; privilege escalation; the OAuth callback; partial and concurrent synchronization; connected and disconnected stores; metrics, ordering and pagination; handling of secrets |
| `test_shopify_client` | Throttling, `Retry-After`, backoff, limited retries, permanent errors, cursor pagination |
| `test_shopify_oauth` | Domain validation, state, HMAC, token encryption |
| `test_sync` | Idempotency, type normalization, failures, history, counts |
| `test_rbac`, `test_team_members` | Role rules, member management |
| `test_invitations` | Delivery failure, acceptance, single use, simultaneous acceptance |
| `test_auth`, `test_profile`, `test_dashboard`, `test_filters_and_details` | Sign-in, profile, metrics, list filters |
| `test_db_safety` | The protection described in section 2 |

### Frontend suites

| Suite | Covers |
|---|---|
| `api` | Error parsing, session expiry |
| `filters` | Query parameters sent to the API |
| `mapping` | API responses become interface data; no invented values; failures are shown; runs of disconnected stores are marked historical |
| `permissions` | Role rules |
| `validation` | Form and domain validation |
| `SyncControls` | Rendered buttons and message with and without a connected store; disconnecting and reconnecting keeps data and history; labels and notice of disconnected stores |

## 2. Development and test databases

| | Development | Test |
|---|---|---|
| Database | `shopsync_db` | `shopsync_test_db` |
| Variable | `DATABASE_URL` | `TEST_DATABASE_URL` |
| Used by | The running API | pytest only |
| Contents | Your data, kept | **Cleared before and after every test** |

> Never point `TEST_DATABASE_URL` at a database whose contents matter.

Three checks in `backend/tests/conftest.py` protect other databases. pytest stops before touching any data if:

1. `TEST_DATABASE_URL` is missing. It never falls back to `DATABASE_URL`.
2. It names the development database, or its name does not contain `test`.
3. The server reports a different database than expected. This is checked again around every test, just before data is cleared.

`test_db_safety` tests these checks.

### Two roles

| Role | Used for |
|---|---|
| Superuser, from `TEST_DATABASE_URL` | Applying migrations and clearing tables |
| `shopsync_app` | Every request and background task under test |

PostgreSQL does not apply Row-Level Security to superusers. If the tests ran as one, they would pass even with isolation broken. Running them as `shopsync_app` makes them use the same rules as a deployment.

The test schema is brought to the latest migration automatically, so the migrations are tested too.

## 3. Running the automated tests

Create the databases and `.env` as described in the [README](README.md#full-setup). Then, with the virtual environment active:

```bash
cd backend
pytest                                    # everything, about two minutes
pytest tests/test_rls.py -v               # one suite
pytest -k "invitation" -v                 # tests whose name matches
```

```bash
cd frontend
npm test                                  # unit and component render tests
npm run lint                              # TypeScript check
npm run build                             # production build
```

Expected at the time of writing: 104 backend and 37 frontend tests pass, with no type errors. The build reports two notices, about bundle size and a Vite configuration feature, which do not affect the application.

## 4. Manual walkthrough

About 20 minutes for everything. Use the full setup with `VITE_DATA_MODE=api`, and a separate browser profile or private window for each user.

The walkthrough creates accounts in your development database. Use fictional addresses such as `owner@alpha.example`. Steps marked *With Shopify credentials* or *With SMTP* can be skipped without them.

### Registration and sign-in

| # | Do | Expect |
|---|---|---|
| 1 | Register "Alpha" | Dashboard opens; you are OWNER |
| 2 | Register again with the same email | "A user with this email address already exists" |
| 3 | Sign in with a wrong password | "Invalid email or password." |
| 4 | Reload the page | Still signed in |
| 5 | Sign out, press Back | Sign-in page |

### Stores and synchronization

| # | Do | Expect |
|---|---|---|
| 6 | Stores → Connect Shopify → demo sandbox store | Store listed as Connected, never synced |
| 7 | Click Sync, open Synchronization | Run changes from Running to Succeeded without reloading; 3 products, 3 orders, 2 customers |
| 8 | Sync again | Counts unchanged: no duplicates |
| 9 | Disconnect the store | Disconnected; Sync is no longer offered. Its records leave the default lists and the dashboard; selecting the store in a list shows them |
| 10 | Connect the demo store again | Same store becomes Connected |
| 11 | *With Shopify credentials:* connect a development store | Consent screen, then back on Stores with a success message |
| 12 | *With Shopify credentials:* cancel on the consent screen | Back on Stores with an error message |

### Dashboard and data

| # | Do | Expect |
|---|---|---|
| 13 | Open the dashboard | Counts match the synced data |
| 14 | Switch 7/14 days and Sales/Orders | Chart and total change |
| 15 | Products: search, status, reset; open a product | Filters work; drawer shows price, inventory, variants, description |
| 16 | Orders: filter Fulfilled; open an order | Only fulfilled orders; drawer states that line items are not synchronized |
| 17 | Customers: "Repeat", "High spend" | List narrows |
| 18 | Stop the API, reload the dashboard | Error message with retry, not zeros |

### Team and roles

| # | Do | Expect |
|---|---|---|
| 19 | Team → add an ADMIN and a MEMBER | Both listed |
| 20 | Sign in as ADMIN, open Add member | Only MEMBER can be chosen; the owner cannot be edited |
| 21 | Sign in as MEMBER | No connect, sync, clear or team controls |
| 22 | As MEMBER, call `POST /api/v1/stores/demo/connect` in Swagger | 403 |
| 23 | Remove the MEMBER while they are signed in | Their next request is refused |
| 24 | *With SMTP:* invite an address, open the link, set a password | Signed in to Alpha; opening the link again is refused |
| 25 | *With SMTP:* invite the owner of another business | Asked for their existing password; workspace menu then lists both |

### Isolation

| # | Do | Expect |
|---|---|---|
| 26 | Register "Beta" | Empty dashboard |
| 27 | As Alpha, open an order from the dashboard and copy its ID from the address bar. As Beta, call `GET /api/v1/orders/{id}` in Swagger | 404 |
| 28 | Run A, B and D of the SQL below | 0 rows, then Alpha's rows, then 0 again |
| 29 | Run C | Ciphertext starting with `gAAAA`, not a token |

Row-Level Security, seen directly in the database. Connect as the API does, with the password from `DATABASE_URL`:

```bash
psql "postgresql://shopsync_app@localhost:5432/shopsync_db"
```

```sql
-- A: no tenant is set, so no rows are visible
SELECT count(*) FROM products;

-- The list of tenants is not under RLS; copy Alpha's id
SELECT id, name FROM tenants;

-- B: the tenant is set for this transaction only
BEGIN;
SELECT set_config('app.current_tenant_id', '<alpha id>', true);
SELECT count(*) FROM products;

-- C: access tokens are encrypted
SELECT shop_domain, left(access_token_encrypted, 12) FROM shopify_stores;
COMMIT;

-- D: the setting ended with the transaction
SELECT count(*) FROM products;
```

These statements only read data.

### Settings

| # | Do | Expect |
|---|---|---|
| 30 | Change your name | Saved |
| 31 | Change the password with a wrong current password | Refused |
| 32 | Business information, Security | Read-only notice; 2FA marked unavailable |
