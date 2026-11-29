import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_register_business_and_owner(client: AsyncClient):
    """Test successful business and initial owner registration."""
    payload = {
        "business_name": "Apex Commerce Ltd",
        "full_name": "Alice Vance",
        "email": "alice@apexcommerce.com",
        "password": "StrongPassword123!",
    }
    response = await client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"
    assert data["role"] == "OWNER"
    assert data["user"]["email"] == "alice@apexcommerce.com"
    assert data["tenant"]["name"] == "Apex Commerce Ltd"


@pytest.mark.asyncio
async def test_register_duplicate_email_fails(client: AsyncClient):
    """Test registering duplicate email is rejected with 400 Bad Request."""
    payload = {
        "business_name": "Store Alpha",
        "full_name": "Bob Smith",
        "email": "bob@example.com",
        "password": "Password123!",
    }
    resp1 = await client.post("/api/v1/auth/register", json=payload)
    assert resp1.status_code == 201

    resp2 = await client.post("/api/v1/auth/register", json=payload)
    assert resp2.status_code == 400
    assert "already exists" in resp2.json()["error"]["message"]


@pytest.mark.asyncio
async def test_login_valid_and_invalid(client: AsyncClient):
    """Test login with valid vs invalid credentials."""
    # 1. Register
    reg_payload = {
        "business_name": "Beta Corp",
        "full_name": "Charlie Brown",
        "email": "charlie@beta.com",
        "password": "CorrectPassword123!",
    }
    await client.post("/api/v1/auth/register", json=reg_payload)

    # 2. Login with wrong password (existing user)
    bad_login = {"email": "charlie@beta.com", "password": "WrongPassword!"}
    bad_resp = await client.post("/api/v1/auth/login", json=bad_login)
    assert bad_resp.status_code == 401
    assert bad_resp.json()["error"]["message"] == "Invalid email or password."

    # 3. Login with non-existent user email
    non_existent = {"email": "nonexistent@beta.com", "password": "WrongPassword!"}
    non_existent_resp = await client.post("/api/v1/auth/login", json=non_existent)
    assert non_existent_resp.status_code == 401
    assert non_existent_resp.json()["error"]["message"] == "Invalid email or password."

    # 4. Login with correct password
    good_login = {"email": "charlie@beta.com", "password": "CorrectPassword123!"}
    good_resp = await client.post("/api/v1/auth/login", json=good_login)
    assert good_resp.status_code == 200
    assert "access_token" in good_resp.json()


@pytest.mark.asyncio
async def test_get_current_profile(client: AsyncClient):
    """Test protected /auth/me profile retrieval."""
    reg_payload = {
        "business_name": "Delta Retail",
        "full_name": "Dana Scully",
        "email": "dana@delta.com",
        "password": "Password123!",
    }
    reg_resp = await client.post("/api/v1/auth/register", json=reg_payload)
    token = reg_resp.json()["access_token"]

    # 1. Request with Bearer token
    headers = {"Authorization": f"Bearer {token}"}
    me_resp = await client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 200
    data = me_resp.json()
    assert data["email"] == "dana@delta.com"
    assert data["active_tenant"]["name"] == "Delta Retail"
    assert data["active_role"] == "OWNER"

    # 2. Request without token
    unauth_resp = await client.get("/api/v1/auth/me")
    assert unauth_resp.status_code == 401
