"""Reference FastAPI app. Routes are added step by step (SPEC section 8)."""

import time
import uuid
from collections.abc import Callable

from fastapi import FastAPI
from pydantic import BaseModel
from starlette.types import ASGIApp, Receive, Scope, Send

from ratelimit_ref.client_ip import client_address, coarse_ip_limit_key, ip_limit_key
from ratelimit_ref.rejection import rejection_headers_and_body
from ratelimit_ref.settings import Settings
from ratelimit_ref.stores.memory import MemoryBucketStore

EXEMPT_PATHS = frozenset({"/healthz"})
MAX_REQUEST_ID_LENGTH = 128


def header_text(raw: bytes | None) -> str | None:
    """A header value as text. Latin-1 maps every byte, so a client that sends bytes
    that are not UTF-8 gets the same parsing as anyone else instead of a 500 before
    the limit runs: an unparseable forwarded entry is simply not an address."""
    return raw.decode("latin-1") if raw is not None else None


def request_id_of(raw: bytes | None) -> str:
    """The edge's request ID when it is short printable ASCII, otherwise a new one."""
    text = header_text(raw) or ""
    if 0 < len(text) <= MAX_REQUEST_ID_LENGTH and text.isascii() and text.isprintable():
        return text
    return uuid.uuid4().hex


class AppIpLimitMiddleware:
    """Per-IP limit inside the app. It is here to be measured against the edge
    doing the same job: every rejection still costs this process a parsed request."""

    def __init__(self, app: ASGIApp, settings: Settings, clock_ms: Callable[[], int] = lambda: time.monotonic_ns() // 1_000_000) -> None:
        self.app = app
        self.settings = settings
        self.clock_ms = clock_ms
        self.per_address = MemoryBucketStore(settings.app_ip_limit, settings.app_ip_limit_max_keys)
        self.per_ipv6_56 = MemoryBucketStore(settings.app_ip_coarse_limit, settings.app_ip_limit_max_keys)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in EXEMPT_PATHS:
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        request_id = request_id_of(headers.get(b"x-request-id"))
        peer = scope["client"][0] if scope.get("client") else ""
        edge_value = headers.get(self.settings.client_ip_header.encode()) if self.settings.client_ip_header else None
        address = client_address(
            peer,
            header_text(headers.get(b"x-forwarded-for")),
            self.settings.trusted_proxy_count,
            self.settings.trusted_proxy_networks,
            header_text(edge_value),
        )
        if address is None:
            # empty-key-decided: a request with no trustworthy client address is refused, loudly.
            await self._send(send, 400, *rejection_headers_and_body("client_address_unavailable", 0, request_id))
            return
        now_ms = self.clock_ms()
        limits = [(self.per_address, ip_limit_key(address))]
        coarse = coarse_ip_limit_key(address)
        if coarse is not None:
            limits.append((self.per_ipv6_56, coarse))
        # All or nothing: a rejection by either limit charges neither.
        evaluated = [(store, key, *store.evaluate(key, now_ms)) for store, key in limits]
        rejected = [decision for _, _, decision, _ in evaluated if not decision.allowed]
        if rejected:
            retry_after_ms = max(decision.retry_after_ms for decision in rejected)
            await self._send(send, 429, *rejection_headers_and_body("rate_limited", retry_after_ms, request_id))
            return
        for store, key, _, state in evaluated:
            store.commit(key, state)
        await self.app(scope, receive, send)

    @staticmethod
    async def _send(send: Send, status: int, headers: list[tuple[bytes, bytes]], body: bytes) -> None:
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})


class Ping(BaseModel):
    ok: bool


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(title="ratelimit-ref")

    @app.get("/healthz", response_model=Ping)
    def healthz() -> Ping:
        return Ping(ok=True)

    @app.get("/public/ping", response_model=Ping)
    def public_ping() -> Ping:
        return Ping(ok=True)

    if settings.app_ip_limit_enabled:
        app.add_middleware(AppIpLimitMiddleware, settings=settings)
    return app
