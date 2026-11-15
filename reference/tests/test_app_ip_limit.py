"""The in-app per-IP limit, driven through its ASGI middleware."""

import asyncio
import ipaddress

from ratelimit_ref.algorithms.token_bucket import TokenBucketConfig
from ratelimit_ref.app import AppIpLimitMiddleware
from ratelimit_ref.settings import Settings

EDGE = "10.89.0.2"


def make_settings() -> Settings:
    return Settings(
        trusted_proxy_count=1,
        trusted_proxy_networks=[ipaddress.ip_network(f"{EDGE}/32")],
        app_ip_limit_enabled=True,
        app_ip_limit=TokenBucketConfig(capacity=40, refill_tokens=20, period_ms=1000),
        app_ip_coarse_limit=TokenBucketConfig(capacity=200, refill_tokens=100, period_ms=1000),
    )


async def passthrough(scope, receive, send) -> None:
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


def make_middleware() -> AppIpLimitMiddleware:
    # A clock that never moves, so no refill happens during a test.
    return AppIpLimitMiddleware(passthrough, make_settings(), clock_ms=lambda: 1_000)


def status_for(middleware: AppIpLimitMiddleware, client: str | bytes, request_id: bytes | None = None) -> int:
    sent: list[dict] = []

    async def send(message: dict) -> None:
        sent.append(message)

    async def receive() -> dict:
        return {"type": "http.request"}

    scope = {
        "type": "http",
        "path": "/public/ping",
        "headers": [(b"x-forwarded-for", client if isinstance(client, bytes) else client.encode())]
        + ([(b"x-request-id", request_id)] if request_id is not None else []),
        "client": (EDGE, 50000),
    }
    asyncio.run(middleware(scope, receive, send))
    return sent[0]["status"]


def test_coarse_prefix_limit_is_looser_than_the_per_64_limit() -> None:
    middleware = make_middleware()
    # 60 households in one /56, one request each: the /56 limit (burst 200) admits them all.
    statuses = [status_for(middleware, f"2001:db8:aa:bb{n:02x}::1") for n in range(60)]
    assert statuses.count(200) == 60


def test_coarse_prefix_limit_still_stops_rotation_across_64s() -> None:
    middleware = make_middleware()
    statuses = [status_for(middleware, f"2001:db8:aa:bb{n % 256:02x}::{n // 256 + 1:x}") for n in range(300)]
    assert statuses.count(200) == 200


def test_rejection_by_one_limit_charges_neither() -> None:
    middleware = make_middleware()
    for n in range(200):
        status_for(middleware, f"2001:db8:aa:bb{n % 200:02x}::9")
    fresh = "2001:db8:aa:bbff::1"
    for _ in range(5):
        assert status_for(middleware, fresh) == 429
    # The /56 is spent, so the fresh /64 was never charged and still has its full burst.
    state = middleware.per_address.state_of("ipv6:2001:db8:aa:bbff::/64")
    assert state is None


def test_health_route_is_not_routed_by_the_edge() -> None:
    from pathlib import Path

    conf = (Path(__file__).resolve().parents[1] / "nginx" / "nginx.conf").read_text()
    assert "location = /healthz {\n            return 404;" in conf


def test_forwarded_header_that_is_not_utf8_is_still_limited() -> None:
    # nginx appends the real client address after whatever the client sent, so the
    # rightmost entry is trustworthy even when the client's part is not text.
    middleware = make_middleware()
    statuses = [status_for(middleware, b"\xff, 198.51.100.4", request_id=b"\xfe\xff") for _ in range(45)]
    assert statuses.count(200) == 40
    assert statuses.count(429) == 5
