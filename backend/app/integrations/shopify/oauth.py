import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
import httpx
from jose import jwt, JWTError
from app.core.config import settings
from app.core.logging import logger

SHOP_DOMAIN_REGEX = re.compile(r"[a-z0-9][a-z0-9\-]*\.myshopify\.com")
STATE_PURPOSE = "shopify_oauth"


class ShopifyOAuthError(Exception):
    """The authorization code could not be exchanged for an access token."""


def sanitize_shop_domain(shop: str) -> str:
    """Normalize a shop domain or pasted store URL to a lowercase hostname."""
    shop = shop.lower().strip()
    if shop.startswith("https://"):
        shop = shop[8:]
    elif shop.startswith("http://"):
        shop = shop[7:]
    return shop.split("/")[0]


def validate_shop_domain(shop: str) -> bool:
    """Validate Shopify store domain format."""
    return bool(shop) and bool(SHOP_DOMAIN_REGEX.fullmatch(sanitize_shop_domain(shop)))


def generate_oauth_state(tenant_id: str, shop: str, user_id: Optional[str] = None) -> str:
    """Generate a tamper-proof signed OAuth state parameter with 10-minute expiry."""
    payload = {
        # Distinguishes state from access tokens, which are signed with the same key.
        "purpose": STATE_PURPOSE,
        "tenant_id": tenant_id,
        "user_id": user_id,
        "shop": shop,
        "nonce": secrets.token_hex(16),
        "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def validate_oauth_state(state: str) -> Optional[Dict[str, Any]]:
    """Validate OAuth state parameter and return payload."""
    try:
        payload = jwt.decode(state, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except JWTError as exc:
        logger.warning(f"OAuth state validation failed: {exc}")
        return None
    if payload.get("purpose") != STATE_PURPOSE:
        logger.warning("OAuth state validation failed: token was not issued as OAuth state")
        return None
    return payload


def verify_shopify_hmac(query_params: Dict[str, Any], client_secret: str) -> bool:
    """
    Verify Shopify callback HMAC signature using SHA256.
    1. Remove 'hmac' and 'signature' keys.
    2. Sort remaining keys lexicographically.
    3. Build query string: 'k1=v1&k2=v2...'.
    4. Compute HMAC-SHA256 and compare with constant-time equality.

    Fails closed when no client secret is configured.
    """
    received_hmac = query_params.get("hmac")
    if not client_secret or not received_hmac:
        return False

    filtered_params = {
        k: v for k, v in query_params.items() if k not in ("hmac", "signature")
    }

    # Sort keys lexicographically
    sorted_pairs = []
    for k in sorted(filtered_params.keys()):
        v = filtered_params[k]
        # Handle list if query param repeated
        if isinstance(v, list):
            v = ",".join(v)
        sorted_pairs.append(f"{k}={v}")

    message = "&".join(sorted_pairs)
    computed_hmac = hmac.new(
        client_secret.encode("utf-8"),
        message.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    # Compare bytes: compare_digest raises TypeError on non-ASCII str input.
    return hmac.compare_digest(computed_hmac.encode(), received_hmac.encode("utf-8"))


async def exchange_code_for_token(shop: str, code: str) -> Dict[str, str]:
    """Exchange OAuth authorization code for an offline Shopify access token."""
    url = f"https://{shop}/admin/oauth/access_token"
    payload = {
        "client_id": settings.SHOPIFY_CLIENT_ID,
        "client_secret": settings.SHOPIFY_CLIENT_SECRET,
        "code": code,
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code != 200:
            raise ShopifyOAuthError(f"Token exchange failed (HTTP {resp.status_code})")
        data = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        if isinstance(exc, httpx.TransportError):
            logger.error(f"Token exchange connection error: {exc}")
        raise ShopifyOAuthError(f"Token exchange failed: {exc.__class__.__name__}") from exc

    access_token = data.get("access_token")
    if not access_token:
        raise ShopifyOAuthError("Token exchange returned no access token")
    return {"access_token": access_token, "scope": data.get("scope", "")}
