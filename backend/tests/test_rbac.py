import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_rbac_roles_permissions(client: AsyncClient):
    """
    RBAC VERIFICATION:
    - OWNER: Can invite members, update roles, disconnect stores.
    - MEMBER: Read-only access to products/orders, blocked from invitations and store management.
    """
    # 1. Register Owner
    reg_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Titan Corp",
            "full_name": "Titan Owner",
            "email": "owner@titan.com",
            "password": "Password123!",
        },
    )
    owner_headers = {"Authorization": f"Bearer {reg_resp.json()['access_token']}"}

    # 2. Owner invites a MEMBER
    invite_resp = await client.post(
        "/api/v1/tenants/invitations",
        headers=owner_headers,
        json={
            "email": "member@titan.com",
            "full_name": "Titan Member",
            "role": "MEMBER",
            "initial_password": "MemberPassword123!",
        },
    )
    assert invite_resp.status_code == 201
    member_user_id = invite_resp.json()["user_id"]

    # 3. Login as MEMBER
    member_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "member@titan.com", "password": "MemberPassword123!"},
    )
    assert member_login.status_code == 200
    member_headers = {"Authorization": f"Bearer {member_login.json()['access_token']}"}

    # 4. Member attempts to invite someone else -> 403 Forbidden
    unauthorized_invite = await client.post(
        "/api/v1/tenants/invitations",
        headers=member_headers,
        json={
            "email": "intruder@titan.com",
            "full_name": "Intruder",
            "role": "ADMIN",
        },
    )
    assert unauthorized_invite.status_code == 403

    # 5. Member attempts to change roles -> 403 Forbidden
    unauthorized_role_change = await client.patch(
        f"/api/v1/tenants/members/{member_user_id}/role",
        headers=member_headers,
        json={"role": "OWNER"},
    )
    assert unauthorized_role_change.status_code == 403

    # 6. Member attempts to connect a store -> 403 Forbidden
    unauthorized_connect = await client.post(
        "/api/v1/stores/demo/connect",
        headers=member_headers,
    )
    assert unauthorized_connect.status_code == 403

    # 7. Owner upgrades Member to ADMIN
    role_update_resp = await client.patch(
        f"/api/v1/tenants/members/{member_user_id}/role",
        headers=owner_headers,
        json={"role": "ADMIN"},
    )
    assert role_update_resp.status_code == 200
    assert role_update_resp.json()["role"] == "ADMIN"


@pytest.mark.asyncio
async def test_remove_member_rbac_rules(client: AsyncClient):
    """
    Test membership removal RBAC rules:
    - OWNER can remove ADMIN and MEMBER.
    - ADMIN can remove MEMBER only.
    - MEMBER cannot remove anyone (403).
    - Nobody can remove an OWNER (403) or themselves (400).
    - Cross-tenant removal returns 404.
    - Non-existent member returns 404.
    """
    # 1. Register Tenant 1 Owner
    reg_t1 = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Apex Retail",
            "full_name": "Apex Owner",
            "email": "owner@apex.com",
            "password": "Password123!",
        },
    )
    assert reg_t1.status_code == 201
    t1_owner_token = reg_t1.json()["access_token"]
    t1_owner_id = reg_t1.json()["user"]["id"]
    t1_owner_headers = {"Authorization": f"Bearer {t1_owner_token}"}

    # 2. Owner invites an ADMIN and MEMBERs to Tenant 1
    inv_admin = await client.post(
        "/api/v1/tenants/invitations",
        headers=t1_owner_headers,
        json={
            "email": "admin@apex.com",
            "full_name": "Apex Admin",
            "role": "ADMIN",
            "initial_password": "Password123!",
        },
    )
    assert inv_admin.status_code == 201
    admin_id = inv_admin.json()["user_id"]

    inv_member = await client.post(
        "/api/v1/tenants/invitations",
        headers=t1_owner_headers,
        json={
            "email": "member@apex.com",
            "full_name": "Apex Member",
            "role": "MEMBER",
            "initial_password": "Password123!",
        },
    )
    assert inv_member.status_code == 201
    member_id = inv_member.json()["user_id"]

    inv_member2 = await client.post(
        "/api/v1/tenants/invitations",
        headers=t1_owner_headers,
        json={
            "email": "member2@apex.com",
            "full_name": "Apex Member Two",
            "role": "MEMBER",
            "initial_password": "Password123!",
        },
    )
    assert inv_member2.status_code == 201
    member2_id = inv_member2.json()["user_id"]

    # Login as ADMIN and MEMBER
    login_admin = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@apex.com", "password": "Password123!"},
    )
    assert login_admin.status_code == 200
    admin_headers = {"Authorization": f"Bearer {login_admin.json()['access_token']}"}

    login_member = await client.post(
        "/api/v1/auth/login",
        json={"email": "member@apex.com", "password": "Password123!"},
    )
    assert login_member.status_code == 200
    member_headers = {"Authorization": f"Bearer {login_member.json()['access_token']}"}

    # 3. Rule: MEMBER cannot remove anyone -> 403 Forbidden
    res_mem_removes_mem = await client.delete(
        f"/api/v1/tenants/members/{member2_id}",
        headers=member_headers,
    )
    assert res_mem_removes_mem.status_code == 403

    # 4. Rule: Nobody can remove an OWNER -> 403 Forbidden
    res_admin_removes_owner = await client.delete(
        f"/api/v1/tenants/members/{t1_owner_id}",
        headers=admin_headers,
    )
    assert res_admin_removes_owner.status_code == 403

    # 5. Rule: Nobody can remove themselves -> 400 Bad Request
    res_owner_removes_self = await client.delete(
        f"/api/v1/tenants/members/{t1_owner_id}",
        headers=t1_owner_headers,
    )
    assert res_owner_removes_self.status_code == 400

    res_admin_removes_self = await client.delete(
        f"/api/v1/tenants/members/{admin_id}",
        headers=admin_headers,
    )
    assert res_admin_removes_self.status_code == 400

    # 6. Rule: Cross-tenant isolation -> 404 Not Found
    reg_t2 = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Beta Retail",
            "full_name": "Beta Owner",
            "email": "owner@beta.com",
            "password": "Password123!",
        },
    )
    assert reg_t2.status_code == 201
    t2_owner_headers = {"Authorization": f"Bearer {reg_t2.json()['access_token']}"}

    res_cross_tenant = await client.delete(
        f"/api/v1/tenants/members/{member_id}",
        headers=t2_owner_headers,
    )
    assert res_cross_tenant.status_code == 404

    # 7. Rule: Non-existent member -> 404 Not Found
    res_non_existent = await client.delete(
        "/api/v1/tenants/members/00000000-0000-0000-0000-000000000000",
        headers=t1_owner_headers,
    )
    assert res_non_existent.status_code == 404

    # 8. Rule: ADMIN cannot remove another ADMIN -> 403 Forbidden
    inv_admin2 = await client.post(
        "/api/v1/tenants/invitations",
        headers=t1_owner_headers,
        json={
            "email": "admin2@apex.com",
            "full_name": "Apex Admin Two",
            "role": "ADMIN",
            "initial_password": "Password123!",
        },
    )
    assert inv_admin2.status_code == 201
    admin2_id = inv_admin2.json()["user_id"]

    res_admin_removes_admin = await client.delete(
        f"/api/v1/tenants/members/{admin2_id}",
        headers=admin_headers,
    )
    assert res_admin_removes_admin.status_code == 403

    # 9. Rule: ADMIN can remove MEMBER -> 200 OK
    res_admin_removes_member = await client.delete(
        f"/api/v1/tenants/members/{member_id}",
        headers=admin_headers,
    )
    assert res_admin_removes_member.status_code == 200
    assert res_admin_removes_member.json()["success"] is True

    # Verify member is no longer in organization members list
    members_list = await client.get("/api/v1/tenants/members", headers=t1_owner_headers)
    assert members_list.status_code == 200
    member_user_ids = [m["user_id"] for m in members_list.json()]
    assert member_id not in member_user_ids

    # 10. Rule: OWNER can remove ADMIN -> 200 OK
    res_owner_removes_admin = await client.delete(
        f"/api/v1/tenants/members/{admin_id}",
        headers=t1_owner_headers,
    )
    assert res_owner_removes_admin.status_code == 200
    assert res_owner_removes_admin.json()["success"] is True

    # Verify admin is no longer in organization members list
    members_list2 = await client.get("/api/v1/tenants/members", headers=t1_owner_headers)
    member_user_ids2 = [m["user_id"] for m in members_list2.json()]
    assert admin_id not in member_user_ids2


@pytest.mark.asyncio
async def test_rbac_admin_role_update_restricted(client: AsyncClient):
    """Verify ADMIN cannot update member roles (OWNER only)."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={"business_name": "Corp", "full_name": "Owner", "email": "o@corp.com", "password": "Password123!"},
    )
    o_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    await client.post(
        "/api/v1/tenants/invitations",
        headers=o_headers,
        json={"email": "a@corp.com", "full_name": "Admin", "role": "ADMIN", "initial_password": "Password123!"},
    )
    inv_mem = await client.post(
        "/api/v1/tenants/invitations",
        headers=o_headers,
        json={"email": "m@corp.com", "full_name": "Member", "role": "MEMBER", "initial_password": "Password123!"},
    )
    mem_id = inv_mem.json()["user_id"]

    login_adm = await client.post("/api/v1/auth/login", json={"email": "a@corp.com", "password": "Password123!"})
    adm_headers = {"Authorization": f"Bearer {login_adm.json()['access_token']}"}

    # ADMIN attempts to promote MEMBER to ADMIN -> 403 Forbidden
    res = await client.patch(f"/api/v1/tenants/members/{mem_id}/role", headers=adm_headers, json={"role": "ADMIN"})
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_rbac_member_sync_restricted(client: AsyncClient):
    """Verify MEMBER cannot trigger manual sync or clear sync history."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={"business_name": "SyncCorp", "full_name": "Owner", "email": "o@sync.com", "password": "Password123!"},
    )
    o_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Connect demo store
    store_resp = await client.post("/api/v1/stores/demo/connect", headers=o_headers)
    store_id = store_resp.json()["id"]

    await client.post(
        "/api/v1/tenants/invitations",
        headers=o_headers,
        json={"email": "m@sync.com", "full_name": "Member", "role": "MEMBER", "initial_password": "Password123!"},
    )
    login_mem = await client.post("/api/v1/auth/login", json={"email": "m@sync.com", "password": "Password123!"})
    mem_headers = {"Authorization": f"Bearer {login_mem.json()['access_token']}"}

    # MEMBER attempts to trigger store sync -> 403 Forbidden
    sync_trigger = await client.post(f"/api/v1/sync/stores/{store_id}", headers=mem_headers, json={"resource_type": "all"})
    assert sync_trigger.status_code == 403

    # MEMBER attempts to clear sync history -> 403 Forbidden
    clear_hist = await client.delete("/api/v1/sync/history", headers=mem_headers)
    assert clear_hist.status_code == 403
