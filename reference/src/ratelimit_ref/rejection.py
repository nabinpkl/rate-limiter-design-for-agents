"""The rejection response every limit in the reference app sends (common check
rejection-response): 429, Retry-After in seconds with jitter, no-store, a
machine-readable error type and the request ID."""

import json
import math
import random

# Retry-After gets up to this many extra seconds so rejected callers do not retry in step.
RETRY_JITTER_SECONDS = 1


def rejection_headers_and_body(error_type: str, retry_after_ms: int, request_id: str) -> tuple[list[tuple[bytes, bytes]], bytes]:
    retry_after_s = max(1, math.ceil(retry_after_ms / 1000)) + random.randint(0, RETRY_JITTER_SECONDS)
    body = json.dumps({"error": {"type": error_type}, "request_id": request_id}).encode()
    headers = [
        (b"content-type", b"application/json"),
        (b"retry-after", str(retry_after_s).encode()),
        (b"cache-control", b"no-store"),
        (b"x-request-id", request_id.encode()),
        (b"content-length", str(len(body)).encode()),
    ]
    return headers, body
