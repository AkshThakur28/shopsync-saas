import pytest
from unittest.mock import patch
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_send_email_invitation_and_rbac(client: AsyncClient):
    """Test generating expiring invitation tokens and enforcing RBAC with mocked SMTP."""
    # 1. Register organization and OWNER
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Acme Global",
            "full_name": "Acme Owner",
            "email": "owner@acme.local",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Add an ADMIN manually
    add_admin = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Acme Admin",
            "email": "admin@acme.local",
            "password": "AdminPassword123!",
            "role": "ADMIN",
        },
    )
    assert add_admin.status_code == 201

    admin_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@acme.local", "password": "AdminPassword123!"},
    )
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    # Add a MEMBER manually
    add_member = await client.post(
        "/api/v1/tenants/members",
        headers=owner_headers,
        json={
            "full_name": "Acme Member",
            "email": "member@acme.local",
            "password": "MemberPassword123!",
            "role": "MEMBER",
        },
    )
    assert add_member.status_code == 201

    member_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "member@acme.local", "password": "MemberPassword123!"},
    )
    member_headers = {"Authorization": f"Bearer {member_login.json()['access_token']}"}

    with patch("app.services.tenant_service.send_invitation_email") as mock_send_email:
        mock_send_email.return_value = None

        # 2. OWNER invites an ADMIN via email -> 201
        owner_inv_resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "invited-admin@acme.local", "role": "ADMIN"},
        )
        assert owner_inv_resp.status_code == 201
        assert owner_inv_resp.json()["email"] == "invited-admin@acme.local"
        assert owner_inv_resp.json()["role"] == "ADMIN"
        assert mock_send_email.called

        # 3. ADMIN invites a MEMBER via email -> 201
        admin_inv_resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=admin_headers,
            json={"email": "invited-member@acme.local", "role": "MEMBER"},
        )
        assert admin_inv_resp.status_code == 201

        # 4. ADMIN attempts to invite an ADMIN -> 403 Forbidden
        admin_inv_admin = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=admin_headers,
            json={"email": "illegal-admin@acme.local", "role": "ADMIN"},
        )
        assert admin_inv_admin.status_code == 403

        # 5. MEMBER attempts to invite anyone -> 403 Forbidden
        member_inv = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=member_headers,
            json={"email": "someone@acme.local", "role": "MEMBER"},
        )
        assert member_inv.status_code == 403


@pytest.mark.asyncio
async def test_invitation_duplicate_and_failure_handling(client: AsyncClient):
    """Test duplicate active invitation rejection and SMTP failure rollback."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Cyber Operations",
            "full_name": "Cyber Owner",
            "email": "owner@cyber.local",
            "password": "Password123!",
        },
    )
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    with patch("app.services.tenant_service.send_invitation_email") as mock_send:
        mock_send.return_value = None

        # 1. Send first invitation
        inv1 = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "dev@cyber.local", "role": "MEMBER"},
        )
        assert inv1.status_code == 201

        # 2. Attempt duplicate active invitation to same email -> 400
        inv_dup = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "dev@cyber.local", "role": "MEMBER"},
        )
        assert inv_dup.status_code == 400
        msg_inv_dup = inv_dup.json().get("error", {}).get("message", inv_dup.json().get("detail", ""))
        assert "active invitation already exists" in msg_inv_dup.lower()

    # 3. Simulate SMTP failure: email fails to deliver
    with patch("app.services.tenant_service.send_invitation_email") as mock_fail:
        mock_fail.side_effect = RuntimeError("SMTP connection timed out")

        inv_fail = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "offline@cyber.local", "role": "MEMBER"},
        )
        assert inv_fail.status_code == 400
        msg_inv_fail = inv_fail.json().get("error", {}).get("message", inv_fail.json().get("detail", ""))
        assert "smtp connection timed out" in msg_inv_fail.lower()


@pytest.mark.asyncio
async def test_accept_invitation_workflow_and_reuse_prevention(client: AsyncClient):
    """Test the full invitation acceptance lifecycle: details lookup, acceptance, and reuse rejection."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Alpha Corp",
            "full_name": "Alpha Owner",
            "email": "owner@alpha.local",
            "password": "Password123!",
        },
    )
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    captured_token = None

    def fake_send_email(recipient_email, tenant_name, raw_token, role):
        nonlocal captured_token
        captured_token = raw_token

    with patch("app.services.tenant_service.send_invitation_email", side_effect=fake_send_email):
        inv_resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "newbie@alpha.local", "role": "MEMBER"},
        )
        assert inv_resp.status_code == 201

    assert captured_token is not None

    # 1. Fetch invitation details using token
    details_resp = await client.get(f"/api/v1/auth/invitations/{captured_token}")
    assert details_resp.status_code == 200
    assert details_resp.json()["email"] == "newbie@alpha.local"
    assert details_resp.json()["role"] == "MEMBER"
    assert details_resp.json()["tenant_name"] == "Alpha Corp"

    # 2. Accept invitation and configure password
    accept_resp = await client.post(
        "/api/v1/auth/invitations/accept",
        json={
            "token": captured_token,
            "full_name": "New Alpha Member",
            "password": "NewMemberPassword123!",
        },
    )
    assert accept_resp.status_code == 200
    assert "access_token" in accept_resp.json()
    assert accept_resp.json()["role"] == "MEMBER"
    assert accept_resp.json()["user"]["email"] == "newbie@alpha.local"

    # 3. Attempt to accept the same token again -> 400 Bad Request
    reuse_resp = await client.post(
        "/api/v1/auth/invitations/accept",
        json={
            "token": captured_token,
            "full_name": "Trying Again",
            "password": "AnotherPassword123!",
        },
    )
    assert reuse_resp.status_code == 400
    msg_reuse = reuse_resp.json().get("error", {}).get("message", reuse_resp.json().get("detail", ""))
    assert "already been accepted" in msg_reuse.lower()

    # 4. User can now login with accepted credentials
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "newbie@alpha.local", "password": "NewMemberPassword123!"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["role"] == "MEMBER"


@pytest.mark.asyncio
async def test_concurrent_invitation_acceptance_race_safety(client: AsyncClient):
    """Verify that concurrent acceptance attempts on the same invitation are atomic and single-use."""
    import asyncio

    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "business_name": "Atomic Corp",
            "full_name": "Atomic Owner",
            "email": "owner@atomic.local",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    owner_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    captured_token = None

    def capture_token(recipient_email, tenant_name, raw_token, role):
        nonlocal captured_token
        captured_token = raw_token

    with patch("app.services.tenant_service.send_invitation_email", side_effect=capture_token):
        inv_resp = await client.post(
            "/api/v1/tenants/invitations/send",
            headers=owner_headers,
            json={"email": "racer@atomic.local", "role": "MEMBER"},
        )
        assert inv_resp.status_code == 201

    assert captured_token is not None

    req1 = client.post(
        "/api/v1/auth/invitations/accept",
        json={
            "token": captured_token,
            "full_name": "Racer One",
            "password": "RacerPassword123!",
        },
    )
    req2 = client.post(
        "/api/v1/auth/invitations/accept",
        json={
            "token": captured_token,
            "full_name": "Racer Two",
            "password": "RacerPassword123!",
        },
    )

    resp1, resp2 = await asyncio.gather(req1, req2)
    statuses = sorted([resp1.status_code, resp2.status_code])
    assert statuses == [200, 400], f"Expected exactly one 200 and one 400, got {statuses}"

    failed_resp = resp1 if resp1.status_code == 400 else resp2
    err_msg = failed_resp.json().get("error", {}).get("message", failed_resp.json().get("detail", ""))
    assert "already been accepted" in err_msg.lower()
