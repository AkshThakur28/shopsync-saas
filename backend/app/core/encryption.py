import base64
import hashlib
from cryptography.fernet import Fernet, InvalidToken
from app.core.config import settings


def _get_fernet_key(raw_key: str) -> bytes:
    """Derive a valid 32-byte URL-safe base64 Fernet key from arbitrary string if needed."""
    try:
        key_bytes = raw_key.encode("utf-8")
        # Check if already a valid fernet key
        Fernet(key_bytes)
        return key_bytes
    except Exception:
        # Derive 32-byte SHA-256 digest and base64-encode it
        digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
        return base64.urlsafe_b64encode(digest)


def encrypt_token(plain_token: str) -> str:
    """Encrypt Shopify access token using AES-128-CBC / Fernet with HMAC authentication."""
    if not plain_token:
        return ""
    fernet_key = _get_fernet_key(settings.SHOPIFY_ENCRYPTION_KEY)
    f = Fernet(fernet_key)
    return f.encrypt(plain_token.encode("utf-8")).decode("utf-8")


def decrypt_token(encrypted_token: str) -> str:
    """Decrypt encrypted Shopify access token."""
    if not encrypted_token:
        return ""
    try:
        fernet_key = _get_fernet_key(settings.SHOPIFY_ENCRYPTION_KEY)
        f = Fernet(fernet_key)
        return f.decrypt(encrypted_token.encode("utf-8")).decode("utf-8")
    except (InvalidToken, Exception) as exc:
        raise ValueError(f"Failed to decrypt stored token: {exc}") from exc


def mask_token(token: str) -> str:
    """Safely mask token for logs or sanitized debug strings (e.g. shpat_****1234)."""
    if not token or len(token) < 8:
        return "********"
    return f"{token[:6]}****{token[-4:]}"
