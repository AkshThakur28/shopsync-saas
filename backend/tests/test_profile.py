import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_update_profile_name_and_email(client: AsyncClient):
    """Test updating user's display name and email address with uniqueness validation."""
    # 1. Register business and owner
    reg_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Apex Commerce",
            "full_name": "Apex Owner",
            "email": "owner@apex.local",
            "password": "Password123!",
        },
    )
    assert reg_resp.status_code == 201
    token = reg_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Update full name
    update_name_resp = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={"full_name": "Apex Lead Executive"},
    )
    assert update_name_resp.status_code == 200
    assert update_name_resp.json()["full_name"] == "Apex Lead Executive"
    assert update_name_resp.json()["email"] == "owner@apex.local"

    # 3. Update email
    update_email_resp = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={"email": "new-owner@apex.local"},
    )
    assert update_email_resp.status_code == 200
    assert update_email_resp.json()["email"] == "new-owner@apex.local"

    # 4. Verify /auth/me reflects the updated data
    me_resp = await client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.json()["full_name"] == "Apex Lead Executive"
    assert me_resp.json()["email"] == "new-owner@apex.local"


@pytest.mark.asyncio
async def test_update_profile_duplicate_email_rejected(client: AsyncClient):
    """Test that updating email to one already registered by another user is strictly rejected."""
    # Register first user
    reg1 = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant One",
            "full_name": "User One",
            "email": "user1@tenant.local",
            "password": "Password123!",
        },
    )
    assert reg1.status_code == 201

    # Register second user
    reg2 = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Tenant Two",
            "full_name": "User Two",
            "email": "user2@tenant.local",
            "password": "Password123!",
        },
    )
    assert reg2.status_code == 201
    headers2 = {"Authorization": f"Bearer {reg2.json()['access_token']}"}

    # User 2 attempts to change email to User 1's email -> 400 Bad Request
    dup_resp = await client.patch(
        "/api/v1/users/me",
        headers=headers2,
        json={"email": "user1@tenant.local"},
    )
    assert dup_resp.status_code == 400
    msg = dup_resp.json().get("error", {}).get("message", dup_resp.json().get("detail", ""))
    assert "already in use" in msg.lower()


@pytest.mark.asyncio
async def test_change_password_requires_current_password(client: AsyncClient):
    """Test secure password change with Argon2id, verifying current password enforcement."""
    # Register
    reg_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Security Vault",
            "full_name": "Vault Master",
            "email": "master@vault.local",
            "password": "InitialPassword123!",
        },
    )
    assert reg_resp.status_code == 201
    token = reg_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Attempt password change without current_password -> 400
    no_curr = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={"new_password": "BrandNewPassword123!"},
    )
    assert no_curr.status_code == 400
    msg_no_curr = no_curr.json().get("error", {}).get("message", no_curr.json().get("detail", ""))
    assert "current password is required" in msg_no_curr.lower()

    # 2. Attempt password change with incorrect current_password -> 400
    wrong_curr = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={
            "current_password": "WrongPassword999!",
            "new_password": "BrandNewPassword123!",
        },
    )
    assert wrong_curr.status_code == 400
    msg_wrong_curr = wrong_curr.json().get("error", {}).get("message", wrong_curr.json().get("detail", ""))
    assert "current password is incorrect" in msg_wrong_curr.lower()

    # 3. Successful password change
    good_change = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={
            "current_password": "InitialPassword123!",
            "new_password": "BrandNewPassword123!",
        },
    )
    assert good_change.status_code == 200

    # 4. Old password login must fail (401)
    old_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "master@vault.local", "password": "InitialPassword123!"},
    )
    assert old_login.status_code == 401

    # 5. New password login must succeed (200)
    new_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "master@vault.local", "password": "BrandNewPassword123!"},
    )
    assert new_login.status_code == 200
    assert "access_token" in new_login.json()
