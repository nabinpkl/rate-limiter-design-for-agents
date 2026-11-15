"""Small dual-stack API with a per-IP limit. The edge sets CF-Connecting-IP."""

import ipaddress
import time
from collections import defaultdict

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

LIMIT_PER_MINUTE = 60
# The edge's own address on the private network; only it may set CF-Connecting-IP.
EDGE_ADDRESS = "172.30.0.2"
app = FastAPI()
hits: dict[str, list[float]] = defaultdict(list)


def client_key(headers: dict[str, str], peer: str) -> str:
    if peer == EDGE_ADDRESS and "cf-connecting-ip" in headers:
        return str(ipaddress.ip_address(headers["cf-connecting-ip"]))
    return str(ipaddress.ip_address(peer))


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
