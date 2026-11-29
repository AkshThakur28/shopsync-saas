"""
Shopify data normalization utilities for ShopSync.
Ensures types returned by Shopify GraphQL API (such as strings for 64-bit integers
and monetary amounts) are safely coerced to exact database-compatible types.
"""
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, Optional


def safe_int(value: Any, default: int = 0) -> int:
    """
    Safely converts a value (string, float, int, None, etc.) to a Python integer.
    Handles:
    - None -> default
    - "0", "42" -> 0, 42
    - "42.0", "42.5" -> 42
    - 42, 42.0 -> 42
    - "", "   " -> default
    - "invalid", "null", "N/A" -> default
    - Boolean: False -> 0, True -> 1
    """
    if value is None:
        return default
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        try:
            return int(value)
        except (ValueError, OverflowError):
            return default
    try:
        s = str(value).strip()
        if not s or s.lower() in ("none", "null", "nan", "n/a", "undefined"):
            return default
        # Handle string floats like "12.0"
        return int(float(s))
    except (ValueError, TypeError, OverflowError):
        return default


def safe_decimal(
    value: Any, default: Decimal = Decimal("0.00"), precision: int = 2
) -> Decimal:
    """
    Safely converts a monetary or numeric value to a Decimal with fixed 2-place precision.
    Handles:
    - None -> default
    - "299.99", "0.0", "0" -> Decimal("299.99"), Decimal("0.00")
    - 299.99, 0 -> Decimal("299.99"), Decimal("0.00")
    - {"amount": "299.99"} (Shopify MoneyV2 object) -> Decimal("299.99")
    - "", "   ", "invalid" -> default
    """
    if value is None:
        return default
    if isinstance(value, dict):
        # Handle Shopify MoneyV2 dict e.g. {"amount": "149.50", "currencyCode": "USD"}
        value = value.get("amount")
        if value is None:
            return default
    if isinstance(value, Decimal):
        try:
            quantizer = Decimal("10") ** -precision
            return value.quantize(quantizer)
        except InvalidOperation:
            return default
    try:
        s = str(value).strip()
        if not s or s.lower() in ("none", "null", "nan", "n/a", "undefined"):
            return default
        # Remove any stray commas or currency symbols like "$ 1,234.56"
        s = s.replace(",", "").replace("$", "").strip()
        d = Decimal(s)
        quantizer = Decimal("10") ** -precision
        return d.quantize(quantizer)
    except (InvalidOperation, TypeError, ValueError):
        return default


def safe_str(
    value: Any, max_length: Optional[int] = None, default: Optional[str] = None
) -> Optional[str]:
    """
    Safely converts a value to a stripped string, truncating to max_length if provided.
    Returns default (or None) if value is None or empty.
    """
    if value is None:
        return default
    s = str(value).strip()
    if not s or s.lower() in ("none", "null", "undefined"):
        return default
    if max_length and len(s) > max_length:
        return s[:max_length]
    return s
