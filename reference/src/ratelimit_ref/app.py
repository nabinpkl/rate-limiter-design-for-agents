"""Reference FastAPI app. Routes are added step by step (SPEC section 8)."""

import time
import uuid

from fastapi import FastAPI
from pydantic import BaseModel
from starlette.types import ASGIApp, Receive, Scope, Send

from ratelimit_ref.client_ip import client_address, coarse_ip_limit_key, ip_limit_key
from ratelimit_ref.rejection import rejection_headers_and_body
from ratelimit_ref.settings import Settings
from ratelimit_ref.stores.memory import MemoryBucketStore

EXEMPT_PATHS = frozenset({"/healthz"})


class AppIpLimitMiddleware:
    """Per-IP limit inside the app. It is here to be measured against the edge
    doing the same job: every rejection still costs this process a parsed request."""

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        self.settings = settings
        self.store = MemoryBucketStore(settings.app_ip_limit, settings.app_ip_limit_max_keys)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in EXEMPT_PATHS:
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        request_id = headers.get(b"x-request-id", b"").decode() or uuid.uuid4().hex
        peer = scope["client"][0] if scope.get("client") else ""
        forwarded = headers.get(b"x-forwarded-for")
        edge_value = headers.get(self.settings.client_ip_header.encode()) if self.settings.client_ip_header else None
        address = client_address(
            peer,
            forwarded.decode() if forwarded else None,
            self.settings.trusted_proxy_count,
            self.settings.trusted_proxy_networks,
            edge_value.decode() if edge_value else None,
        )
        if address is None:
            # empty-key-decided: a request with no trustworthy client address is refused, loudly.
            await self._send(send, 400, *rejection_headers_and_body("client_address_unavailable", 0, request_id))
            return
        now_ms = time.monotonic_ns() // 1_000_000
        keys = [ip_limit_key(address)]
        coarse = coarse_ip_limit_key(address)
        if coarse is not None:
            keys.append(f"coarse:{coarse}")
        for key in keys:
            decision = self.store.take(key, now_ms)
            if not decision.allowed:
                await self._send(send, 429, *rejection_headers_and_body("rate_limited", decision.retry_after_ms, request_id))
                return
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
