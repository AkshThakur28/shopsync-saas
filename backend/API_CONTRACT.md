# ShopSync REST API (v1)

| | |
|---|---|
| Base URL | `http://localhost:8000/api/v1` |
| Interactive documentation | http://localhost:8000/docs |
| OpenAPI document | `/api/v1/openapi.json` |
| Format | JSON |
| Authentication | `Authorization: Bearer <access_token>` |

All values in the examples are fictional. Amounts are strings, so that decimals stay exact. Dates are ISO 8601 in UTC.

### Trying it out

In Swagger UI, call `POST /auth/register`, copy `access_token` from the response, choose **Authorize**, and paste it. From a Unix shell:

```bash
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "jane@acmeretail.com", "password": "StrongPassword123!"}'

curl http://localhost:8000/api/v1/stores -H "Authorization: Bearer <access_token>"
```

From PowerShell:

```powershell
$api = "http://localhost:8000/api/v1"
$body = @{ email = "jane@acmeretail.com"; password = "StrongPassword123!" } | ConvertTo-Json
$login = Invoke-RestMethod "$api/auth/login" -Method Post -ContentType "application/json" -Body $body
Invoke-RestMethod "$api/stores" -Headers @{ Authorization = "Bearer $($login.access_token)" }
```

### Endpoints

Access: *Public* needs no token; *Signed in* needs a valid user; *Member* needs an active membership of the token's tenant; *Admin* needs OWNER or ADMIN; *Owner* needs OWNER; *Shopify* is called by Shopify with a signed request.

| Method | Path | Access | Section |
|---|---|---|---|
| **Authentication** | | | |
| POST | `/auth/register` | Public | 1.1 |
| POST | `/auth/login` | Public | 1.2 |
| GET | `/auth/me` | Member | 1.3 |
| PATCH | `/users/me` | Member | 1.4 |
| PATCH | `/auth/me` | Member | 1.6 |
| POST | `/auth/switch-tenant` | Signed in | 1.5 |
| POST | `/auth/logout` | Signed in | 1.7 |
| **Organization** | | | |
| GET | `/tenants/current` | Member | 2.1 |
| GET | `/tenants/members` | Member | 2.2 |
| POST | `/tenants/members` | Admin | 2.3 |
| PATCH | `/tenants/members/{user_id}` | Admin | 2.4 |
| DELETE | `/tenants/members/{user_id}` | Admin | 2.5 |
| PATCH | `/tenants/members/{user_id}/role` | Owner | 2.9 |
| PATCH | `/users/{user_id}/role` | Owner | 2.9 |
| **Invitations** | | | |
| POST | `/tenants/invitations/send` | Admin | 2.6 |
| POST | `/tenants/invitations` | Admin | 2.6 |
| GET | `/auth/invitations/{token}` | Public | 2.7 |
| POST | `/auth/invitations/accept` | Public | 2.8 |
| **Stores** | | | |
| GET | `/stores` | Member | 3.1 |
| GET | `/stores/{store_id}` | Member | 3.5 |
| POST | `/stores/shopify/connect` | Admin | 3.2 |
| GET | `/stores/shopify/callback` | Shopify | 3.2 |
| POST | `/stores/demo/connect` | Admin | 3.3 |
| DELETE | `/stores/{store_id}` | Admin | 3.4 |
| **Data** | | | |
| GET | `/products` | Member | 4.1 |
| GET | `/products/{product_id}` | Member | 4.1 |
| GET | `/orders` | Member | 4.2 |
| GET | `/orders/{order_id}` | Member | 4.2 |
| GET | `/customers` | Member | 4.3 |
| GET | `/customers/{customer_id}` | Member | 4.3 |
| **Dashboard** | | | |
| GET | `/dashboard/summary` | Member | 5.1 |
| GET | `/dashboard/recent-orders` | Member | 5.2 |
| GET | `/dashboard/sync-activity` | Member | 5.3 |
| GET | `/dashboard/sales-trend` | Member | 5.4 |
| **Synchronization** | | | |
| POST | `/sync/stores/{store_id}` | Admin | 6.1 |
| GET | `/sync/stores/{store_id}/status` | Member | 6.2 |
| GET | `/sync/history` | Member | 6.3 |
| DELETE | `/sync/history` | Admin | 6.4 |

The sections below describe each endpoint. Errors are described in [section 7](#7-error-format).

---

## 1. Authentication & Tenant Registration

### 1.1 Business Registration
- **POST** `/auth/register`
- **Body**:
  ```json
  {
    "business_name": "Acme Retail Ltd",
    "full_name": "Jane Doe",
    "email": "jane@acmeretail.com",
    "password": "StrongPassword123!"
  }
  ```
- **Response** (`201 Created`):
  ```json
  {
    "access_token": "eyJhbGciOi...",
    "token_type": "bearer",
    "expires_in": 86400,
    "user": {
      "id": "u-uuid-123",
      "email": "jane@acmeretail.com",
      "full_name": "Jane Doe"
    },
    "tenant": {
      "id": "t-uuid-456",
      "name": "Acme Retail Ltd",
      "slug": "acme-retail-ltd",
      "status": "ACTIVE"
    },
    "role": "OWNER"
  }
  ```

### 1.2 User Login
- **POST** `/auth/login`
- **Body**:
  ```json
  {
    "email": "jane@acmeretail.com",
    "password": "StrongPassword123!"
  }
  ```
- **Response** (`200 OK`): Same format as registration (see 1.1).
- A user with several memberships is signed in to the oldest active one. Use 1.5 to switch.

### 1.3 Get Current Profile
- **GET** `/auth/me`
- **Headers**: `Authorization: Bearer <TOKEN>`
- **Response** (`200 OK`):
  ```json
  {
    "id": "u-uuid-123",
    "email": "jane@acmeretail.com",
    "full_name": "Jane Doe",
    "is_active": true,
    "created_at": "2026-11-28T10:00:00Z",
    "active_tenant": {
      "id": "t-uuid-456",
      "name": "Acme Retail Ltd",
      "slug": "acme-retail-ltd",
      "status": "ACTIVE"
    },
    "active_role": "OWNER",
    "memberships": [
      {
        "tenant": {
          "id": "t-uuid-456",
          "name": "Acme Retail Ltd",
          "slug": "acme-retail-ltd",
          "status": "ACTIVE"
        },
        "role": "OWNER",
        "joined_at": "2026-11-28T10:00:00Z"
      }
    ]
  }
  ```

### 1.4 Update User Profile
- **PATCH** `/users/me`
- **Headers**: `Authorization: Bearer <token>`
- **Body**:
  ```json
  {
    "full_name": "Jane Doe Updated",
    "email": "jane.new@acmeretail.com",
    "current_password": "CurrentPassword123!",
    "new_password": "NewSecurePassword123!"
  }
  ```
- **Rules**:
  - Only the fields sent are changed.
  - `email`: Validates uniqueness across all users; returns HTTP 400 if taken.
  - `new_password`: Requires valid `current_password` verified with Argon2id; returns HTTP 400 if omitted or incorrect.
- **Response** (`200 OK`): Updated user profile object.

### 1.5 Switch Active Tenant
- **POST** `/auth/switch-tenant`
- **Body**: `{ "tenant_id": "t-uuid-789" }`
- **Response** (`200 OK`): Same as login, with a token scoped to that tenant. HTTP 403 without an active membership.

### 1.6 Update Profile (Alias)
- **PATCH** `/auth/me`
- **Permissions**: Any active member, for their own account only.
- Behaves exactly like `PATCH /users/me` (see 1.4).
- **Body** (all fields optional):
  ```json
  {
    "full_name": "Jane Doe Updated",
    "email": "jane.new@acmeretail.com",
    "current_password": "CurrentPassword123!",
    "new_password": "NewSecurePassword123!"
  }
  ```
- **Rules**: `full_name` 2–100 characters, `email` at most 255, `new_password` 8–128. `current_password` is required only to change the password.
- **Response** (`200 OK`): The profile, in the same format as `GET /auth/me` (see 1.3).
- **Errors**: HTTP 400 if the email is taken, or the current password is missing or incorrect; HTTP 422 for invalid input.

### 1.7 Logout
- **POST** `/auth/logout`
- **Permissions**: Any signed-in, active user. Unlike other authenticated endpoints, it does not check tenant membership.
- **Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Successfully logged out."
  }
  ```
- Tokens are stateless: the server does not revoke the token, which stays valid until it expires. The client must delete it.

> **Authorization.** Every authenticated endpoint, except `/auth/logout` (see 1.7) and `/auth/switch-tenant` (see 1.5), checks, in the database, that the user is still an active member of the token's tenant (HTTP 403 otherwise). Roles come from that membership, not from the token.

---

## 2. Organization & Memberships

### 2.1 Get Current Tenant Details
- **GET** `/tenants/current`
- **Response** (`200 OK`):
  ```json
  {
    "id": "t-uuid-456",
    "name": "Acme Retail Ltd",
    "slug": "acme-retail-ltd",
    "status": "ACTIVE",
    "created_at": "2026-11-28T10:00:00Z"
  }
  ```

### 2.2 List Members
- **GET** `/tenants/members`
- **Response** (`200 OK`): Array of members:
  ```json
  [
    {
      "membership_id": "m-uuid-1",
      "user_id": "u-uuid-123",
      "email": "jane@acmeretail.com",
      "full_name": "Jane Doe",
      "role": "OWNER",
      "is_active": true,
      "joined_at": "2026-11-28T10:00:00Z"
    }
  ]
  ```

### 2.3 Manual Add Member (OWNER or ADMIN)
- **POST** `/tenants/members`
- **Body**:
  ```json
  {
    "email": "colleague@acmeretail.com",
    "full_name": "John Colleague",
    "role": "MEMBER",
    "password": "InitialTempPassword123!"
  }
  ```
- **RBAC**:
  - `OWNER` can create `ADMIN` and `MEMBER`.
  - `ADMIN` can create `MEMBER` only (creating `ADMIN` or `OWNER` returns HTTP 403).
  - `MEMBER` cannot add members (returns HTTP 403).

### 2.4 Edit Member (OWNER or ADMIN)
- **PATCH** `/tenants/members/{user_id}`
- **Body**:
  ```json
  {
    "full_name": "John C. Colleague",
    "email": "john.c@acmeretail.com",
    "role": "ADMIN",
    "password": "OptionalNewPassword123!"
  }
  ```
- **RBAC**:
  - `OWNER` can edit `ADMIN` and `MEMBER` accounts, and their own details. Other `OWNER` accounts cannot be edited, and an `OWNER` cannot demote themselves.
  - `ADMIN` can edit `MEMBER` accounts only (cannot edit other `ADMIN` or `OWNER`).
  - Only `OWNER` can promote/demote roles.
  - If target user belongs to multiple tenants, email and password changes are rejected with HTTP 400 for tenant safety.

### 2.5 Remove Member
- **DELETE** `/tenants/members/{user_id}`
- **RBAC**:
  - `OWNER` can remove `ADMIN` and `MEMBER`.
  - `ADMIN` can remove `MEMBER` only.
  - `MEMBER` cannot remove anyone (HTTP 403).
  - Nobody can remove an `OWNER` (HTTP 403) or themselves (HTTP 400).
- **Response** (`200 OK`): Confirmation message; tenant data and global user account preserved.

### 2.6 Send Email Invitation (OWNER or ADMIN)
- **POST** `/tenants/invitations/send`
- **Body**:
  ```json
  {
    "email": "invitee@acmeretail.com",
    "role": "MEMBER"
  }
  ```
- **Response** (`201 Created`): Details of created invitation; delivers email via SMTP with secure acceptance link. HTTP 400 if SMTP is not configured or delivery fails; nothing is stored in that case.
- **POST** `/tenants/invitations` accepts the same body, or `full_name` + `initial_password` to create the member directly.

### 2.7 Fetch Invitation Details (Public)
- **GET** `/auth/invitations/{token}`
- **Response** (`200 OK`):
  ```json
  {
    "id": "inv-uuid-1",
    "email": "invitee@acmeretail.com",
    "role": "MEMBER",
    "tenant_id": "t-uuid-456",
    "tenant_name": "Acme Retail Ltd",
    "expires_at": "2026-12-01T10:00:00Z",
    "is_expired": false,
    "account_exists": false
  }
  ```

### 2.8 Accept Invitation (Public)
- **POST** `/auth/invitations/accept`
- **Body**:
  ```json
  {
    "token": "raw-cryptographic-token",
    "full_name": "Invited User",
    "password": "SecurePassword123!"
  }
  ```
- **Response** (`200 OK`): Login response scoped to the inviting tenant. The token is single-use.
- If `account_exists` is true, `password` must be the account's existing password (HTTP 401 otherwise). An invitation never changes an existing account's password or name.

### 2.9 Change Member Role (OWNER only)
- **PATCH** `/tenants/members/{user_id}/role`
- **PATCH** `/users/{user_id}/role` (alias with identical behaviour)
- **Permissions**: `OWNER`. `ADMIN` and `MEMBER` receive HTTP 403.
- **Body** (`role` is `OWNER`, `ADMIN` or `MEMBER`):
  ```json
  {
    "role": "ADMIN"
  }
  ```
- **Response** (`200 OK`):
  ```json
  {
    "membership_id": "m-uuid-2",
    "user_id": "u-uuid-789",
    "email": "colleague@acmeretail.com",
    "full_name": "John Colleague",
    "role": "ADMIN",
    "is_active": true,
    "joined_at": "2026-11-28T10:00:00Z"
  }
  ```
- **Errors**:
  - HTTP 400 when demoting yourself from `OWNER`.
  - HTTP 403 when changing another `OWNER`.
  - HTTP 404 if the user is not a member of the current tenant.
  - HTTP 422 for an unknown role.

---

## 3. Shopify Store Integration

### 3.1 List Connected Stores
- **GET** `/stores`
- **Response** (`200 OK`):
  ```json
  [
    {
      "id": "s-uuid-1",
      "tenant_id": "t-uuid-456",
      "shop_domain": "my-store.myshopify.com",
      "scope": "read_products,read_orders,read_customers",
      "is_active": true,
      "is_demo": false,
      "installed_at": "2026-11-28T10:15:00Z",
      "created_at": "2026-11-28T10:15:00Z",
      "products_count": 17,
      "orders_count": 4,
      "customers_count": 3,
      "last_synced_at": "2026-11-28T10:30:00Z",
      "api_version": "2026-10"
    }
  ]
  ```
  *(Note: Access tokens are encrypted in the backend database and NEVER exposed).*

### 3.2 Initiate Shopify OAuth (OWNER or ADMIN)
- **POST** `/stores/shopify/connect`
- **Body**:
  ```json
  {
    "shop": "my-shop.myshopify.com"
  }
  ```
- **Response** (`200 OK`):
  ```json
  {
    "authorization_url": "https://my-shop.myshopify.com/admin/oauth/authorize?client_id=...&scope=...&redirect_uri=...&state=...",
    "state": "signed-csrf-state-token",
    "shop": "my-shop.myshopify.com"
  }
  ```
  *Frontend action: Redirect user browser to `authorization_url`.*
- HTTP 503 if the server has no Shopify app credentials.

**Callback** — **GET** `/stores/shopify/callback` is called by Shopify. It redirects to the frontend:
- `/stores?shopify_status=connected&shop=...`
- `/stores?shopify_status=error&error_description=...` (cancelled, or no token issued)

A bad HMAC, state or shop returns HTTP 400; a user who lost permission in the meantime, HTTP 403.

### 3.3 Connect Demo Sandbox Store (OWNER or ADMIN)
- **POST** `/stores/demo/connect`
- Connects a built-in store (`shopsync-demo.myshopify.com`, `is_demo: true`) whose data is generated by the server, so that synchronization can be tried without a Shopify account.
- **Response** (`201 Created`): The store, in the format of 3.1. Calling it again reconnects the same store.

### 3.4 Disconnect Store (OWNER or ADMIN only)
- **DELETE** `/stores/{store_id}`
- **Response** (`200 OK`):
  ```json
  {
    "success": true,
    "message": "Store successfully disconnected."
  }
  ```
- Erases the stored access token. Synchronized data is kept.

### 3.5 Get Store Details
- **GET** `/stores/{store_id}`
- **Permissions**: Any active member (`OWNER`, `ADMIN` or `MEMBER`).
- **Body**: None.
- **Response** (`200 OK`): One store. The access token is never returned.
  ```json
  {
    "id": "s-uuid-1",
    "tenant_id": "t-uuid-456",
    "shop_domain": "my-store.myshopify.com",
    "scope": "read_products,read_orders,read_customers",
    "is_active": true,
    "is_demo": false,
    "installed_at": "2026-11-28T10:15:00Z",
    "created_at": "2026-11-28T10:15:00Z",
    "products_count": 17,
    "orders_count": 4,
    "customers_count": 3,
    "last_synced_at": "2026-11-28T10:30:00Z",
    "api_version": "2026-10"
  }
  ```
  `installed_at` and `last_synced_at` can be `null`.
- **Errors**: HTTP 404 if the store does not exist or belongs to another tenant.

---

## 4. Products, Orders & Customers

Lists are paginated. `page` starts at 1, and `page_size` is 1–100 (default 20). Filters are optional and can be combined. Text filters ignore case. A single record returns HTTP 404 if it does not exist or belongs to another tenant.

All lists share this format:
```json
{
  "items": [...],
  "total": 42,
  "page": 1,
  "page_size": 20,
  "total_pages": 3
}
```

### 4.1 Products
- **GET** `/products?page=1&page_size=20&search=headphones&vendor=Audio&status=ACTIVE&store_id=...`
- **GET** `/products/{product_id}`
- **Item Schema**:
  ```json
  {
    "id": "p-uuid-1",
    "tenant_id": "t-uuid-456",
    "store_id": "s-uuid-1",
    "shopify_product_id": "gid://shopify/Product/1001",
    "title": "ShopSync Wireless Headphones",
    "handle": "shopsync-wireless-headphones",
    "vendor": "ShopSync Audio",
    "product_type": "Electronics",
    "status": "ACTIVE",
    "variants_count": 3,
    "raw_data": { "totalInventory": 84, "priceRangeV2": { "minVariantPrice": { "amount": "299.99", "currencyCode": "USD" } } },
    "created_at": "2026-11-28T10:30:00Z",
    "updated_at": "2026-11-28T10:30:00Z"
  }
  ```

### 4.2 Orders
- **GET** `/orders?page=1&page_size=20&search=1042&status=PAID&fulfillment_status=FULFILLED&store_id=...`
- Sorted by `placed_at`, newest first. `status` is the financial status.
- **GET** `/orders/{order_id}`
- **Item Schema**:
  ```json
  {
    "id": "o-uuid-1",
    "tenant_id": "t-uuid-456",
    "store_id": "s-uuid-1",
    "shopify_order_id": "gid://shopify/Order/5001",
    "order_number": "#1042",
    "email": "customer@example.com",
    "total_price": "299.99",
    "currency": "USD",
    "financial_status": "PAID",
    "fulfillment_status": "FULFILLED",
    "placed_at": "2026-11-27T14:22:00Z",
    "created_at": "2026-11-28T10:30:00Z",
    "updated_at": "2026-11-28T10:30:00Z"
  }
  ```

### 4.3 Customers
- **GET** `/customers?page=1&page_size=20&search=connor&min_orders=3&min_spent=1000&store_id=...`
- `min_spent` compares nominal amounts, without currency conversion.
- **GET** `/customers/{customer_id}`
- **Item Schema**:
  ```json
  {
    "id": "c-uuid-1",
    "tenant_id": "t-uuid-456",
    "store_id": "s-uuid-1",
    "shopify_customer_id": "gid://shopify/Customer/9001",
    "first_name": "Sarah",
    "last_name": "Connor",
    "email": "sarah.connor@example.com",
    "phone": "+15550192834",
    "orders_count": 3,
    "total_spent": "649.97",
    "currency": "USD",
    "created_at": "2026-11-28T10:30:00Z",
    "updated_at": "2026-11-28T10:30:00Z"
  }
  ```

---

## 5. Dashboard

### 5.1 Dashboard Summary
- **GET** `/dashboard/summary`
- **Response** (`200 OK`):
  ```json
  {
    "total_stores": 2,
    "total_products": 154,
    "total_orders": 89,
    "total_customers": 72,
    "total_revenue": "24950.00",
    "currency": "USD",
    "revenue_by_currency": [{ "currency": "USD", "orders": 89, "revenue": "24950.00" }],
    "products_by_type": [{ "product_type": "Electronics", "count": 40 }],
    "stores": [
      {
        "id": "s-uuid-1",
        "shop_domain": "shopsync-demo.myshopify.com",
        "is_active": true,
        "is_demo": true,
        "last_sync": "2026-11-28T10:30:00Z",
        "sync_status": "SUCCESS"
      }
    ],
    "last_sync_time": "2026-11-28T10:30:00Z"
  }
  ```

  `total_stores` counts connected stores. `total_revenue` is gross order value in `currency`, the currency with the most orders; amounts in other currencies are listed separately and never added together.

### 5.2 Recent Orders Feed
- **GET** `/dashboard/recent-orders?limit=10`
- Newest orders by date placed. `limit` is 1–50 (default 10).
- **Response** (`200 OK`):
  ```json
  [
    {
      "id": "o-uuid-1",
      "shopify_order_id": "gid://shopify/Order/5001",
      "order_number": "#1042",
      "customer_email": "customer@example.com",
      "total_price": "299.99",
      "currency": "USD",
      "financial_status": "PAID",
      "fulfillment_status": "FULFILLED",
      "store_id": "s-uuid-1",
      "placed_at": "2026-11-27T14:22:00Z",
      "created_at": "2026-11-28T10:30:00Z"
    }
  ]
  ```

### 5.3 Recent Sync Activity Feed
- **GET** `/dashboard/sync-activity?limit=10`
- Newest synchronization runs. `limit` is 1–50 (default 10).
- **Response** (`200 OK`):
  ```json
  [
    {
      "id": "sync-uuid-1",
      "store_id": "s-uuid-1",
      "shop_domain": "shopsync-demo.myshopify.com",
      "resource_type": "ALL",
      "status": "SUCCESS",
      "items_synced": 8,
      "error_message": null,
      "started_at": "2026-11-28T10:29:50Z",
      "completed_at": "2026-11-28T10:30:00Z"
    }
  ]
  ```

### 5.4 Sales Trend
- **GET** `/dashboard/sales-trend?days=14`
- `days` is 1–90 (default 14).
- **Response**: `{ "currency": "USD", "points": [{ "date": "2026-11-28", "orders": 2, "sales": "449.49" }] }`, one point per UTC day.

---

## 6. Data Synchronization

### 6.1 Trigger Sync (OWNER or ADMIN)
- **POST** `/sync/stores/{store_id}`
- **Body** (optional):
  ```json
  {
    "resource_type": "ALL"
  }
  ```
  `resource_type` is `ALL` (default), `PRODUCTS`, `ORDERS` or `CUSTOMERS`.
- **Response** (`202 Accepted`): the run continues in the background.
  ```json
  {
    "sync_id": "sync-uuid-1",
    "store_id": "s-uuid-1",
    "resource_type": "ALL",
    "status": "IN_PROGRESS",
    "items_synced": 0,
    "error_message": null,
    "started_at": "2026-11-28T10:29:50Z",
    "completed_at": null
  }
  ```
- HTTP 409 if a run is already in progress for the store; HTTP 400 if the store is disconnected.

### 6.2 Check Sync Status
- **GET** `/sync/stores/{store_id}/status`
- Returns the latest run of the store, in the format of 6.1. HTTP 404 if there is none.
- Poll until `status` is `"SUCCESS"`, `"PARTIAL"` (some resources failed) or `"FAILED"`.

### 6.3 Sync History
- **GET** `/sync/history?page=1&page_size=20&store_id=...`
- Runs in the format of 6.1, newest first, paginated as in section 4.
- An `ALL` run adds one entry per resource with its own count and status.

### 6.4 Clear History (OWNER or ADMIN)
- **DELETE** `/sync/history`
- Deletes the tenant's run history. Products, orders, customers and stores are not affected.
- **Response** (`200 OK`): `{ "message": "Synchronization history cleared successfully", "deleted_count": 12 }`

---

## 7. Error Format
All errors share one format:
```json
{
  "error": {
    "message": "Human-readable error description",
    "code": "HTTP_404"
  },
  "timestamp": "2026-11-28T10:30:00.000000+00:00"
}
```
Validation errors (`422 Unprocessable Entity`) include field details:
```json
{
  "error": {
    "message": "Input validation failed",
    "code": "VALIDATION_ERROR",
    "details": [
      {
        "field": "body.email",
        "message": "String should match pattern '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'"
      }
    ]
  },
  "timestamp": "2026-11-28T10:30:00.000000+00:00"
}
```

| Status | Meaning |
|---|---|
| 400 | The request conflicts with a rule, for example an email that is already used |
| 401 | Missing, invalid or expired token, or wrong credentials |
| 403 | No active membership, or the role does not allow the action |
| 404 | The record does not exist, or belongs to another tenant |
| 409 | Conflict: a synchronization is already running, or two requests created the same record |
| 422 | Invalid input, with details per field |
| 500 | Unexpected error, without internal details. The `X-Request-ID` response header identifies the request in the server log |
| 503 | Shopify app credentials are not configured on the server |
