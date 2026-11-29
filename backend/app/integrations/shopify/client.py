import asyncio
import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, AsyncIterator, Dict, List, Optional
import httpx
from app.core.config import settings
from app.core.logging import logger
from app.integrations.shopify.graphql_queries import (
    PRODUCTS_QUERY,
    ORDERS_QUERY,
    CUSTOMERS_QUERY,
)
from app.integrations.shopify.normalization import safe_int, safe_decimal, safe_str

MAX_ATTEMPTS = 4
MAX_WAIT_SECONDS = 60.0


class ShopifyAPIError(RuntimeError):
    """Shopify rejected a request, or it still failed after all retries."""


def _retry_after_seconds(response: httpx.Response, default: float) -> float:
    try:
        return max(0.0, float(response.headers["Retry-After"]))
    except (KeyError, ValueError):  # header absent or an HTTP date
        return default


def _is_throttled(errors: List[Dict[str, Any]]) -> bool:
    return any((e.get("extensions") or {}).get("code") == "THROTTLED" for e in errors)


def _throttle_wait_seconds(data: Dict[str, Any], default: float) -> float:
    """How long the leaky bucket needs to refill enough for this query."""
    cost = (data.get("extensions") or {}).get("cost") or {}
    bucket = cost.get("throttleStatus") or {}
    try:
        missing = float(cost["requestedQueryCost"]) - float(bucket["currentlyAvailable"])
        return max(0.0, missing / float(bucket["restoreRate"]))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return default


def _days_ago(days: int) -> str:
    """Recent timestamp in Shopify's format, for demo data."""
    moment = datetime.now(timezone.utc) - timedelta(days=days)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


class ShopifyGraphQLClient:
    """
    Shopify Admin GraphQL API client: cursor pagination, rate-limit handling with
    bounded retries, and a clearly labelled Demo Sandbox mode.
    """

    def __init__(
        self,
        shop_domain: str,
        access_token: str,
        api_version: str = settings.SHOPIFY_API_VERSION,
        is_demo: bool = False,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ):
        self.shop_domain = shop_domain
        self.access_token = access_token
        self.api_version = api_version
        self.is_demo = is_demo
        self.transport = transport  # lets tests replace the network
        self.endpoint = f"https://{shop_domain}/admin/api/{api_version}/graphql.json"

    async def execute_query(
        self, query: str, variables: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Execute a GraphQL query. Network errors, HTTP 429, HTTP 5xx and GraphQL
        THROTTLED errors are retried; anything else fails immediately.
        """
        if self.is_demo:
            return self._mock_demo_response(query, variables)

        headers = {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": self.access_token,
        }
        payload = {"query": query, "variables": variables or {}}

        async with httpx.AsyncClient(timeout=20.0, transport=self.transport) as client:
            for attempt in range(MAX_ATTEMPTS):
                backoff = 2.0**attempt
                try:
                    resp = await client.post(self.endpoint, json=payload, headers=headers)
                except httpx.RequestError as exc:
                    failure = f"Network error contacting Shopify ({exc.__class__.__name__})"
                    wait = backoff
                else:
                    if resp.status_code == 200:
                        data = resp.json()
                        errors = data.get("errors")
                        if not errors:
                            cost = (data.get("extensions") or {}).get("cost")
                            logger.debug(f"Shopify query cost for {self.shop_domain}: {cost}")
                            return data
                        if isinstance(errors, str):
                            errors = [{"message": errors}]
                        if not _is_throttled(errors):
                            messages = "; ".join(e.get("message", "Unknown error") for e in errors)
                            raise ShopifyAPIError(f"Shopify GraphQL returned errors: {messages}")
                        failure = "Shopify API rate limit exceeded (THROTTLED)"
                        wait = _throttle_wait_seconds(data, backoff)
                    elif resp.status_code == 429:
                        failure = "Shopify API rate limit exceeded (HTTP 429)"
                        wait = _retry_after_seconds(resp, backoff)
                    elif resp.status_code >= 500:
                        failure = f"Shopify is temporarily unavailable (HTTP {resp.status_code})"
                        wait = backoff
                    elif resp.status_code == 401:
                        raise ShopifyAPIError(
                            "Shopify rejected the access token. Reconnect the store."
                        )
                    else:
                        raise ShopifyAPIError(
                            f"Shopify GraphQL request failed (HTTP {resp.status_code})"
                        )

                if attempt == MAX_ATTEMPTS - 1:
                    raise ShopifyAPIError(f"{failure} after {MAX_ATTEMPTS} attempts")
                delay = min(wait, MAX_WAIT_SECONDS) + random.uniform(0.1, 0.5)
                logger.warning(f"{failure}; retrying in {delay:.1f}s")
                await asyncio.sleep(delay)

        raise AssertionError("unreachable")

    async def _iterate_nodes(
        self, query: str, resource: str, page_size: int
    ) -> AsyncIterator[Dict[str, Any]]:
        """Yield every node of a connection, following cursors to the last page."""
        cursor: Optional[str] = None
        while True:
            res = await self.execute_query(query, {"first": page_size, "after": cursor})
            connection = (res.get("data") or {}).get(resource) or {}
            for edge in connection.get("edges") or []:
                yield edge["node"]

            page_info = connection.get("pageInfo") or {}
            if not page_info.get("hasNextPage"):
                return
            next_cursor = page_info.get("endCursor")
            if not next_cursor or next_cursor == cursor:
                # Continuing would fetch the same page forever.
                raise ShopifyAPIError(f"Shopify returned an invalid cursor for {resource}")
            cursor = next_cursor

    async def fetch_all_products(self, page_size: int = 50) -> List[Dict[str, Any]]:
        """Fetch all products using cursor pagination."""
        return [
            {
                "shopify_product_id": str(node["id"]),
                "title": safe_str(node.get("title"), max_length=500, default="Untitled Product"),
                "handle": safe_str(node.get("handle"), max_length=500),
                "vendor": safe_str(node.get("vendor"), max_length=255),
                "product_type": safe_str(node.get("productType"), max_length=255),
                "status": safe_str(node.get("status"), max_length=50, default="ACTIVE"),
                "variants_count": safe_int(node.get("totalVariants"), default=1),
                "raw_data": node,
            }
            async for node in self._iterate_nodes(PRODUCTS_QUERY, "products", page_size)
        ]

    async def fetch_all_orders(self, page_size: int = 50) -> List[Dict[str, Any]]:
        """Fetch all orders the granted scopes allow, using cursor pagination."""
        orders = []
        async for node in self._iterate_nodes(ORDERS_QUERY, "orders", page_size):
            money = (node.get("totalPriceSet") or {}).get("shopMoney") or {}
            orders.append({
                "shopify_order_id": str(node["id"]),
                "order_number": safe_str(node.get("name"), max_length=100, default="Unknown"),
                "email": safe_str(node.get("email"), max_length=255),
                "total_price": safe_decimal(money.get("amount"), default=Decimal("0.00")),
                "currency": safe_str(money.get("currencyCode"), max_length=10, default="USD"),
                # Never assume PAID: an order without a status must not look settled.
                "financial_status": safe_str(node.get("displayFinancialStatus"), max_length=50, default="UNKNOWN"),
                "fulfillment_status": safe_str(node.get("displayFulfillmentStatus"), max_length=50, default="UNFULFILLED"),
                "raw_data": node,
            })
        return orders

    async def fetch_all_customers(self, page_size: int = 50) -> List[Dict[str, Any]]:
        """Fetch all customers using cursor pagination."""
        return [
            {
                "shopify_customer_id": str(node["id"]),
                "first_name": safe_str(node.get("firstName"), max_length=255),
                "last_name": safe_str(node.get("lastName"), max_length=255),
                "email": safe_str(node.get("email"), max_length=255),
                "phone": safe_str(node.get("phone"), max_length=50),
                "orders_count": safe_int(node.get("numberOfOrders"), default=0),
                "total_spent": safe_decimal(
                    (node.get("amountSpent") or {}).get("amount"), default=Decimal("0.00")
                ),
                "raw_data": node,
            }
            async for node in self._iterate_nodes(CUSTOMERS_QUERY, "customers", page_size)
        ]

    def _mock_demo_response(
        self, query: str, variables: Optional[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """Provides realistic simulation for labelled Demo Sandbox stores."""
        if "getProducts" in query:
            return {
                "data": {
                    "products": {
                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                        "edges": [
                            {
                                "cursor": "c1",
                                "node": {
                                    "id": "gid://shopify/Product/1001",
                                    "title": "ShopSync Wireless Noise-Cancelling Headphones",
                                    "handle": "shopsync-wireless-headphones",
                                    "vendor": "ShopSync Audio",
                                    "productType": "Electronics",
                                    "status": "ACTIVE",
                                    "totalVariants": 3,
                                    "totalInventory": 84,
                                    "description": "Over-ear wireless headphones with active noise cancelling.",
                                    "priceRangeV2": {
                                        "minVariantPrice": {"amount": "299.99", "currencyCode": "USD"}
                                    },
                                },
                            },
                            {
                                "cursor": "c2",
                                "node": {
                                    "id": "gid://shopify/Product/1002",
                                    "title": "Ergonomic Memory Foam Office Chair",
                                    "handle": "ergonomic-office-chair",
                                    "vendor": "ComfortDesk",
                                    "productType": "Furniture",
                                    "status": "ACTIVE",
                                    "totalVariants": 2,
                                    "totalInventory": 18,
                                    "description": "Adjustable office chair with memory foam lumbar support.",
                                    "priceRangeV2": {
                                        "minVariantPrice": {"amount": "149.50", "currencyCode": "USD"}
                                    },
                                },
                            },
                            {
                                "cursor": "c3",
                                "node": {
                                    "id": "gid://shopify/Product/1003",
                                    "title": "Smart Fitness & Health Tracking Watch v4",
                                    "handle": "smart-fitness-watch-v4",
                                    "vendor": "PulseTech",
                                    "productType": "Wearables",
                                    "status": "ACTIVE",
                                    "totalVariants": 4,
                                    "totalInventory": 6,
                                    "description": "Fitness watch with heart-rate and sleep tracking.",
                                    "priceRangeV2": {
                                        "minVariantPrice": {"amount": "89.00", "currencyCode": "USD"}
                                    },
                                },
                            },
                        ],
                    }
                }
            }
        elif "getOrders" in query:
            return {
                "data": {
                    "orders": {
                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                        "edges": [
                            {
                                "cursor": "o1",
                                "node": {
                                    "id": "gid://shopify/Order/5001",
                                    "name": "#1042",
                                    "email": "sarah.connor@example.com",
                                    "displayFinancialStatus": "PAID",
                                    "displayFulfillmentStatus": "FULFILLED",
                                    "totalPriceSet": {
                                        "shopMoney": {"amount": "299.99", "currencyCode": "USD"}
                                    },
                                    "createdAt": _days_ago(2),
                                },
                            },
                            {
                                "cursor": "o2",
                                "node": {
                                    "id": "gid://shopify/Order/5002",
                                    "name": "#1043",
                                    "email": "james.wilson@example.com",
                                    "displayFinancialStatus": "PAID",
                                    "displayFulfillmentStatus": "UNFULFILLED",
                                    "totalPriceSet": {
                                        "shopMoney": {"amount": "149.50", "currencyCode": "USD"}
                                    },
                                    "createdAt": _days_ago(1),
                                },
                            },
                            {
                                "cursor": "o3",
                                "node": {
                                    "id": "gid://shopify/Order/5003",
                                    "name": "#1044",
                                    "email": "elena.rostova@example.com",
                                    "displayFinancialStatus": "PENDING",
                                    "displayFulfillmentStatus": "UNFULFILLED",
                                    "totalPriceSet": {
                                        "shopMoney": {"amount": "89.00", "currencyCode": "USD"}
                                    },
                                    "createdAt": _days_ago(0),
                                },
                            },
                        ],
                    }
                }
            }
        elif "getCustomers" in query:
            return {
                "data": {
                    "customers": {
                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                        "edges": [
                            {
                                "cursor": "cust1",
                                "node": {
                                    "id": "gid://shopify/Customer/9001",
                                    "firstName": "Sarah",
                                    "lastName": "Connor",
                                    "email": "sarah.connor@example.com",
                                    "phone": "+15550192834",
                                    "numberOfOrders": 3,
                                    "amountSpent": {"amount": "649.97", "currencyCode": "USD"},
                                    "createdAt": "2026-05-12T10:00:00Z",
                                },
                            },
                            {
                                "cursor": "cust2",
                                "node": {
                                    "id": "gid://shopify/Customer/9002",
                                    "firstName": "James",
                                    "lastName": "Wilson",
                                    "email": "james.wilson@example.com",
                                    "phone": "+15550197721",
                                    "numberOfOrders": 1,
                                    "amountSpent": {"amount": "149.50", "currencyCode": "USD"},
                                    "createdAt": "2026-11-20T16:45:00Z",
                                },
                            },
                        ],
                    }
                }
            }
        return {"data": {}}
