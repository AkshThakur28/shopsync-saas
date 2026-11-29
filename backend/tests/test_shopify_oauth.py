import hashlib
import hmac
from app.core.encryption import encrypt_token, decrypt_token, mask_token
from app.integrations.shopify.oauth import (
    validate_shop_domain,
    sanitize_shop_domain,
    generate_oauth_state,
    validate_oauth_state,
    verify_shopify_hmac,
)


def test_validate_shop_domain():
    # Valid domains
    assert validate_shop_domain("my-store.myshopify.com") is True
    assert validate_shop_domain("quick-mart-99.myshopify.com") is True
    assert validate_shop_domain("https://clean-store.myshopify.com") is True
    assert validate_shop_domain("http://clean-store.myshopify.com/") is True

    # Invalid domains
    assert validate_shop_domain("notshopify.com") is False
    assert validate_shop_domain("myshopify.com") is False
    assert validate_shop_domain("attacker.com/store.myshopify.com") is False
    assert validate_shop_domain("") is False
    assert validate_shop_domain("store.myshopify.com.attacker.com") is False


def test_sanitize_shop_domain():
    assert sanitize_shop_domain("https://MY-STORE.myshopify.com/admin") == "my-store.myshopify.com"
    assert sanitize_shop_domain("http://Store.myshopify.com") == "store.myshopify.com"


def test_oauth_state_generation_and_validation():
    tenant_id = "tenant-12345"
    shop = "test-store.myshopify.com"

    # 1. Generate state
    state = generate_oauth_state(tenant_id, shop)
    assert isinstance(state, str)
    assert len(state) > 20

    # 2. Validate valid state
    payload = validate_oauth_state(state)
    assert payload is not None
    assert payload["tenant_id"] == tenant_id
    assert payload["shop"] == shop
    assert "nonce" in payload

    # 3. Validate tampered state
    tampered_state = state[:-5] + "XXXXX"
    assert validate_oauth_state(tampered_state) is None
    assert validate_oauth_state("invalid.jwt.token") is None


def test_shopify_hmac_verification():
    secret = "hush_shopify_secret_key"
    params = {
        "code": "0907a61c0c8d55e99db179b68161bc00",
        "shop": "some-shop.myshopify.com",
        "state": "0.6784241404160823",
        "timestamp": "1337178173",
    }
    # Compute valid HMAC
    sorted_pairs = [f"{k}={params[k]}" for k in sorted(params.keys())]
    message = "&".join(sorted_pairs)
    computed_hmac = hmac.new(
        secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    params_with_hmac = params.copy()
    params_with_hmac["hmac"] = computed_hmac

    # 1. Valid HMAC should pass
    assert verify_shopify_hmac(params_with_hmac, secret) is True

    # 2. Wrong secret should fail
    assert verify_shopify_hmac(params_with_hmac, "wrong_secret") is False

    # 3. Tampered param should fail
    tampered_params = params_with_hmac.copy()
    tampered_params["code"] = "tampered_code"
    assert verify_shopify_hmac(tampered_params, secret) is False


def test_token_encryption_and_masking():
    plain_token = "shpat_a1b2c3d4e5f6g7h8i9j0"

    # 1. Encrypt
    encrypted = encrypt_token(plain_token)
    assert encrypted != plain_token
    assert "shpat" not in encrypted

    # 2. Decrypt
    decrypted = decrypt_token(encrypted)
    assert decrypted == plain_token

    # 3. Mask
    masked = mask_token(plain_token)
    assert masked.startswith("shpat_")
    assert masked.endswith("i9j0")
    assert "b2c3d4e5f6" not in masked
