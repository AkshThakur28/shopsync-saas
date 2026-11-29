from datetime import datetime, timezone
from typing import List
from urllib.parse import urlencode
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.core.encryption import encrypt_token
from app.core.logging import logger
from app.db.session import get_db, set_tenant_rls_context
from app.dependencies.auth import get_current_tenant_id, require_role
from app.integrations.shopify.oauth import (
    validate_shop_domain,
    sanitize_shop_domain,
    generate_oauth_state,
    validate_oauth_state,
    verify_shopify_hmac,
    exchange_code_for_token,
    ShopifyOAuthError,
)
from app.models.membership import TenantMembership, TenantRole
from app.repositories.store_repo import StoreRepository
from app.repositories.user_repo import TenantMembershipRepository
from app.services.store_service import StoreService
from app.schemas.store import (
    ShopifyConnectRequest,
    ShopifyOAuthInitResponse,
    StoreResponse,
)
from app.schemas.common import SuccessResponse

router = APIRouter(prefix="/stores", tags=["Shopify Stores"])

STORE_MANAGER_ROLES = [TenantRole.OWNER, TenantRole.ADMIN]


@router.get(
    "",
    response_model=List[StoreResponse],
    summary="List Connected Stores",
    description="List all Shopify stores connected to the current tenant organization.",
)
async def list_stores(
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> List[StoreResponse]:
    service = StoreService(session, tenant_id)
    return await service.list_stores()


@router.post(
    "/shopify/connect",
    response_model=ShopifyOAuthInitResponse,
    summary="Initiate Shopify OAuth",
    description="Validates shop domain and returns Shopify OAuth authorization URL with CSRF state.",
)
async def initiate_shopify_oauth(
    req: ShopifyConnectRequest,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role(STORE_MANAGER_ROLES)
    ),
) -> ShopifyOAuthInitResponse:
    if not settings.shopify_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Shopify app credentials are not configured on this server. Use the demo sandbox store instead.",
        )
    if not validate_shop_domain(req.shop):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Shopify domain. Format must match: your-store.myshopify.com",
        )

    shop = sanitize_shop_domain(req.shop)
    state = generate_oauth_state(tenant_id, shop, membership.user_id)

    params = {
        "client_id": settings.SHOPIFY_CLIENT_ID,
        "scope": settings.SHOPIFY_SCOPES,
        "redirect_uri": settings.SHOPIFY_REDIRECT_URI,
        "state": state,
    }
    auth_url = f"https://{shop}/admin/oauth/authorize?{urlencode(params)}"

    return ShopifyOAuthInitResponse(
        authorization_url=auth_url,
        state=state,
        shop=shop,
    )


def _frontend_redirect(**params: str) -> RedirectResponse:
    """Send the merchant's browser back to the Stores page with the outcome."""
    base = settings.FRONTEND_URL.rstrip("/")
    return RedirectResponse(f"{base}/stores?{urlencode(params)}", status_code=302)


@router.get(
    "/shopify/callback",
    summary="Shopify OAuth Callback",
    description="Validates HMAC, checks CSRF state, exchanges authorization code for encrypted token, then redirects to the frontend.",
    response_class=RedirectResponse,
    status_code=302,
)
async def shopify_oauth_callback(
    request: Request,
    shop: str = Query(""),
    code: str = Query(""),
    state: str = Query(""),
    session: AsyncSession = Depends(get_db),
):
    # 1. Verify HMAC (always: an unconfigured secret fails closed)
    if not verify_shopify_hmac(dict(request.query_params), settings.SHOPIFY_CLIENT_SECRET):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Shopify HMAC verification failed.",
        )

    # 2. Verify OAuth state (CSRF prevention)
    state_payload = validate_oauth_state(state)
    if not state_payload:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OAuth state parameter.",
        )

    tenant_id = state_payload["tenant_id"]
    sanitized_shop = sanitize_shop_domain(shop)
    if not validate_shop_domain(shop) or state_payload["shop"] != sanitized_shop:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Shop domain in callback does not match state parameter.",
        )

    if not code:
        return _frontend_redirect(
            shopify_status="error",
            error_description="Shopify authorization was cancelled or did not complete.",
        )

    # 3. The user who started the flow must still be allowed to connect stores
    membership = await TenantMembershipRepository(session).get_membership(
        tenant_id, state_payload.get("user_id") or ""
    )
    if (
        not membership
        or not membership.is_active
        or membership.role not in STORE_MANAGER_ROLES
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You no longer have permission to connect stores for this organization.",
        )

    # 4. Exchange code for access token
    try:
        token_data = await exchange_code_for_token(sanitized_shop, code)
    except ShopifyOAuthError as exc:
        logger.error(f"Shopify OAuth for {sanitized_shop} failed: {exc}")
        return _frontend_redirect(
            shopify_status="error",
            error_description="Shopify did not issue an access token. Please try again.",
        )

    # 5. Encrypt and persist the token inside the tenant that started the flow
    await set_tenant_rls_context(session, tenant_id)
    store_repo = StoreRepository(session, tenant_id)
    values = {
        "access_token_encrypted": encrypt_token(token_data["access_token"]),
        "scope": token_data["scope"] or settings.SHOPIFY_SCOPES,
        "is_active": True,
        "is_demo": False,
        "installed_at": datetime.now(timezone.utc),
        "uninstalled_at": None,
    }
    existing_store = await store_repo.get_by_domain(sanitized_shop)
    if existing_store:
        for field, value in values.items():
            setattr(existing_store, field, value)
    else:
        await store_repo.create(shop_domain=sanitized_shop, **values)
    await session.commit()

    return _frontend_redirect(shopify_status="connected", shop=sanitized_shop)


@router.post(
    "/demo/connect",
    response_model=StoreResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Connect Demo Sandbox Store",
    description="Connects a clearly labelled Demo Sandbox Store for testing without requiring live Shopify credentials.",
)
async def connect_demo_store(
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role(STORE_MANAGER_ROLES)
    ),
    session: AsyncSession = Depends(get_db),
) -> StoreResponse:
    store_repo = StoreRepository(session, tenant_id)
    demo_domain = "shopsync-demo.myshopify.com"
    target = await store_repo.get_by_domain(demo_domain)
    now = datetime.now(timezone.utc)

    if target:
        target.is_active = True
        target.installed_at = now
        target.uninstalled_at = None
    else:
        target = await store_repo.create(
            shop_domain=demo_domain,
            access_token_encrypted=encrypt_token("demo-sandbox-token"),
            scope="read_products,read_orders,read_customers",
            is_active=True,
            is_demo=True,
            installed_at=now,
        )
    await session.commit()
    return await StoreService(session, tenant_id).get_store(target.id)


@router.get(
    "/{store_id}",
    response_model=StoreResponse,
    summary="Get Store Details",
    description="Fetch single store details (token is never returned).",
)
async def get_store(
    store_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    session: AsyncSession = Depends(get_db),
) -> StoreResponse:
    service = StoreService(session, tenant_id)
    return await service.get_store(store_id)


@router.delete(
    "/{store_id}",
    response_model=SuccessResponse,
    summary="Disconnect Store",
    description="Disconnect store and wipe stored credentials (Requires OWNER or ADMIN).",
)
async def disconnect_store(
    store_id: str,
    tenant_id: str = Depends(get_current_tenant_id),
    membership: TenantMembership = Depends(
        require_role(STORE_MANAGER_ROLES)
    ),
    session: AsyncSession = Depends(get_db),
) -> SuccessResponse:
    service = StoreService(session, tenant_id)
    await service.disconnect_store(store_id)
    return SuccessResponse(success=True, message="Store successfully disconnected.")
