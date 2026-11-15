"""Small API behind a reverse proxy, with a per-IP limit in middleware."""

import time
from collections import defaultdict

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

LIMIT_PER_MINUTE = 60
app = FastAPI()
hits: dict[str, list[float]] = defaultdict(list)


def client_key(headers: dict[str, str], peer: str) -> str:
    forwarded = headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return peer


@app.middleware("http")
async def per_ip_limit(request: Request, call_next):
    key = client_key(dict(request.headers), request.client.host)
    now = time.time()
    hits[key] = [t for t in hits[key] if now - t < 60] + [now]
    if len(hits[key]) > LIMIT_PER_MINUTE:
        return JSONResponse({"detail": "too many requests"}, status_code=429)
    return await call_next(request)


@app.get("/public/ping")
def ping() -> dict:
    return {"ok": True}
