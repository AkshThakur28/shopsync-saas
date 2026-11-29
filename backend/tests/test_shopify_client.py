"""Shopify GraphQL client: retries, rate limits and pagination, with no network access."""
import json
import httpx
import pytest
from app.integrations.shopify import client as client_module
from app.integrations.shopify.client import ShopifyAPIError, ShopifyGraphQLClient

OK = {"data": {"shop": {"name": "x"}}}


@pytest.fixture
def waits(monkeypatch):
    """Record requested delays instead of sleeping, without jitter."""
    recorded = []

    async def fake_sleep(seconds):
        recorded.append(seconds)

    monkeypatch.setattr(client_module.asyncio, "sleep", fake_sleep)
    monkeypatch.setattr(client_module.random, "uniform", lambda a, b: 0.0)
    return recorded


def make_client(handler) -> ShopifyGraphQLClient:
    return ShopifyGraphQLClient(
        "unit-test.myshopify.com", "synthetic-token", transport=httpx.MockTransport(handler)
    )


def scripted(*responses):
    """Return the given responses in order, and count the calls made."""
    queue = list(responses)
    calls = []

    def handler(request):
        calls.append(request)
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    return handler, calls


def throttled(cost=None):
    # Shape documented by Shopify: the message is "Throttled", the code is THROTTLED.
    body = {"errors": [{"message": "Throttled", "extensions": {"code": "THROTTLED"}}]}
    if cost:
        body["extensions"] = {"cost": cost}
    return httpx.Response(200, json=body)


async def test_graphql_throttled_error_is_retried(waits):
    handler, calls = scripted(throttled(), httpx.Response(200, json=OK))
    assert await make_client(handler).execute_query("{ shop }") == OK
    assert len(calls) == 2


async def test_throttle_wait_is_computed_from_query_cost(waits):
    cost = {
        "requestedQueryCost": 300,
        "throttleStatus": {"currentlyAvailable": 100, "restoreRate": 50},
    }
    handler, _ = scripted(throttled(cost), httpx.Response(200, json=OK))
    await make_client(handler).execute_query("{ shop }")
    assert waits == [4.0]


async def test_http_429_honours_retry_after(waits):
    handler, _ = scripted(
        httpx.Response(429, headers={"Retry-After": "7.5"}), httpx.Response(200, json=OK)
    )
    await make_client(handler).execute_query("{ shop }")
    assert waits == [7.5]


async def test_invalid_retry_after_falls_back_to_backoff(waits):
    handler, _ = scripted(
        httpx.Response(429, headers={"Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT"}),
        httpx.Response(200, json=OK),
    )
    await make_client(handler).execute_query("{ shop }")
    assert waits == [1.0]


async def test_server_and_network_errors_back_off_exponentially(waits):
    handler, _ = scripted(
        httpx.Response(503),
        httpx.ConnectError("down"),
        httpx.Response(502),
        httpx.Response(200, json=OK),
    )
    await make_client(handler).execute_query("{ shop }")
    assert waits == [1.0, 2.0, 4.0]


async def test_retries_are_bounded(waits):
    handler, calls = scripted(*[httpx.Response(429) for _ in range(10)])
    with pytest.raises(ShopifyAPIError, match="rate limit"):
        await make_client(handler).execute_query("{ shop }")
    assert len(calls) == client_module.MAX_ATTEMPTS
    assert len(waits) == client_module.MAX_ATTEMPTS - 1


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(401),
        httpx.Response(403),
        httpx.Response(200, json={"errors": [{"message": "Access denied for customers field."}]}),
        httpx.Response(200, json={"errors": "[API] Invalid API key"}),
    ],
)
async def test_permanent_errors_are_not_retried(waits, response):
    handler, calls = scripted(response)
    with pytest.raises(ShopifyAPIError):
        await make_client(handler).execute_query("{ shop }")
    assert len(calls) == 1
    assert waits == []


async def test_access_token_is_sent_only_as_header(waits):
    handler, calls = scripted(httpx.Response(200, json=OK))
    await make_client(handler).execute_query("{ shop }")
    assert calls[0].headers["X-Shopify-Access-Token"] == "synthetic-token"
    assert "synthetic-token" not in str(calls[0].url)
    assert b"synthetic-token" not in calls[0].content


def page(ids, has_next, cursor):
    return httpx.Response(
        200,
        json={
            "data": {
                "products": {
                    "pageInfo": {"hasNextPage": has_next, "endCursor": cursor},
                    "edges": [{"node": {"id": i, "title": i}} for i in ids],
                }
            }
        },
    )


async def test_pagination_follows_cursors_without_gaps_or_duplicates(waits):
    handler, calls = scripted(
        page(["p1", "p2"], True, "c1"), throttled(), page(["p3"], True, "c2"), page(["p4"], False, "c3")
    )
    products = await make_client(handler).fetch_all_products(page_size=2)
    assert [p["shopify_product_id"] for p in products] == ["p1", "p2", "p3", "p4"]
    cursors = [json.loads(c.content)["variables"]["after"] for c in calls]
    assert cursors == [None, "c1", "c1", "c2"]


@pytest.mark.parametrize("bad_cursor", [None, "c1"])
async def test_pagination_stops_on_a_cursor_that_does_not_advance(waits, bad_cursor):
    handler, _ = scripted(page(["p1"], True, "c1"), page(["p2"], True, bad_cursor))
    with pytest.raises(ShopifyAPIError, match="invalid cursor"):
        await make_client(handler).fetch_all_products()
