import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_manual_add_member_rbac_rules(client: AsyncClient):
    """Test RBAC restrictions on manual team member creation."""
    # 1. Register organization and OWNER
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Nexus Retail",
            "full_name": "Nexus Owner",
            "email": "owner@nexus.local",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    owner_token = reg.json()["access_token"]
    owner_headers = {"Authorization": f"Bearer {owner_token}"}

    # 2. OWNER adds an ADMIN
    add_admin_resp = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Nexus Admin",
            "email": "admin@nexus.local",
            "password": "AdminPassword123!",
            "role": "ADMIN",
        },
    )
    assert add_admin_resp.status_code == 201
    assert add_admin_resp.json()["role"] == "ADMIN"
    admin_user_id = add_admin_resp.json()["user_id"]

    # 3. OWNER adds a MEMBER
    add_member_resp = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Nexus Member 1",
            "email": "member1@nexus.local",
            "password": "MemberPassword123!",
            "role": "MEMBER",
        },
    )
    assert add_member_resp.status_code == 201
    assert add_member_resp.json()["role"] == "MEMBER"

    # 4. Login as ADMIN
    admin_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@nexus.local", "password": "AdminPassword123!"},
    )
    assert admin_login.status_code == 200
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    # 5. ADMIN adds a MEMBER -> allowed
    admin_adds_member = await client.post(
        "/api/v1/tenants/members",
        headers=admin_headers,
        json={
            "full_name": "Nexus Member 2",
            "email": "member2@nexus.local",
            "password": "MemberPassword123!",
            "role": "MEMBER",
        },
    )
    assert admin_adds_member.status_code == 201
    member2_user_id = admin_adds_member.json()["user_id"]

    # 6. ADMIN attempts to add an ADMIN -> 403 Forbidden
    admin_adds_admin = await client.post(
        "/api/v1/tenants/members",
        headers=admin_headers,
        json={
            "full_name": "Nexus Rogue Admin",
            "email": "rogue-admin@nexus.local",
            "password": "Password123!",
            "role": "ADMIN",
        },
    )
    assert admin_adds_admin.status_code == 403

    # 7. Login as MEMBER
    member_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "member1@nexus.local", "password": "MemberPassword123!"},
    )
    assert member_login.status_code == 200
    member_headers = {"Authorization": f"Bearer {member_login.json()['access_token']}"}

    # 8. MEMBER attempts to add anyone -> 403 Forbidden
    member_adds = await client.post(
        "/api/v1/tenants/members",
        headers=member_headers,
        json={
            "full_name": "Nexus Member 3",
            "email": "member3@nexus.local",
            "password": "MemberPassword123!",
            "role": "MEMBER",
        },
    )
    assert member_adds.status_code == 403


@pytest.mark.asyncio
async def test_manual_add_member_duplicate_and_login(client: AsyncClient):
    """Test duplicate rejection and immediate authentication of manually added members."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Echo Dynamics",
            "full_name": "Echo Owner",
            "email": "owner@echo.local",
            "password": "Password123!",
        },
    )
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Create member
    add_resp = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Echo Analyst",
            "email": "analyst@echo.local",
            "password": "AnalystSecurePassword123!",
            "role": "MEMBER",
        },
    )
    assert add_resp.status_code == 201

    # Attempt to add with the same email again -> 400 Bad Request
    dup_resp = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Duplicate Analyst",
            "email": "analyst@echo.local",
            "password": "AnotherPassword123!",
            "role": "MEMBER",
        },
    )
    assert dup_resp.status_code == 400

    # New member can sign in immediately
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "analyst@echo.local", "password": "AnalystSecurePassword123!"},
    )
    assert login_resp.status_code == 200
    assert "access_token" in login_resp.json()
    assert login_resp.json()["user"]["full_name"] == "Echo Analyst"


@pytest.mark.asyncio
async def test_edit_member_functionality_and_security(client: AsyncClient):
    """Test editing member details (name, email, role, password) and RBAC boundaries."""
    # Register business
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Titan Works",
            "full_name": "Titan Owner",
            "email": "owner@titan.local",
            "password": "Password123!",
        },
    )
    owner_id = reg.json()["user"]["id"]
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Add a member
    add_m = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Junior Developer",
            "email": "junior@titan.local",
            "password": "InitialPass123!",
            "role": "MEMBER",
        },
    )
    member_user_id = add_m.json()["user_id"]

    # 1. OWNER edits MEMBER: promotes to ADMIN, updates name, email, resets password
    edit_resp = await client.patch(
        f"/api/v1/tenants/members/{member_user_id}",
        headers=owner_headers,
        json={
            "full_name": "Senior Developer",
            "email": "senior@titan.local",
            "role": "ADMIN",
            "password": "NewSeniorPass123!",
        },
    )
    assert edit_resp.status_code == 200
    assert edit_resp.json()["full_name"] == "Senior Developer"
    assert edit_resp.json()["email"] == "senior@titan.local"
    assert edit_resp.json()["role"] == "ADMIN"

    # 2. Member signs in with new password and new email
    new_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "senior@titan.local", "password": "NewSeniorPass123!"},
    )
    assert new_login.status_code == 200
    senior_admin_headers = {"Authorization": f"Bearer {new_login.json()['access_token']}"}

    # 3. ADMIN cannot edit OWNER -> 403 Forbidden
    admin_edits_owner = await client.patch(
        f"/api/v1/tenants/members/{owner_id}",
        headers=senior_admin_headers,
        json={"role": "MEMBER"},
    )
    assert admin_edits_owner.status_code == 403

    # 4. OWNER cannot demote themselves -> 400 Bad Request
    owner_demotes_self = await client.patch(
        f"/api/v1/tenants/members/{owner_id}",
        headers=owner_headers,
        json={"role": "MEMBER"},
    )
    assert owner_demotes_self.status_code == 400
