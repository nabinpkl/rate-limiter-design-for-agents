"""Every limit, address, count and size the reference app uses, read from the
environment once at startup. Limit defaults match reference/nginx/nginx.conf.

Proxy trust fails closed: with no configuration the app trusts no proxy and
keys on the socket address. Trusting a proxy needs both TRUSTED_PROXY_COUNT and
TRUSTED_PROXY_NETWORKS, the exact addresses of the proxies in front of the app
(ip-limit-at-the-edge/client-ip-from-trusted-hop)."""

import ipaddress
import os
from dataclasses import dataclass, field

from ratelimit_ref.algorithms.token_bucket import TokenBucketConfig
from ratelimit_ref.client_ip import Network


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    if raw.lower() in ("1", "true", "yes"):
        return True
    if raw.lower() in ("0", "false", "no"):
        return False
    raise ValueError(f"{name} must be true or false, got {raw!r}")


def _env_int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _env_networks(name: str) -> list[Network]:
    raw = os.environ.get(name, "")
    return [ipaddress.ip_network(part.strip()) for part in raw.split(",") if part.strip()]


@dataclass(frozen=True)
class Settings:
    trusted_proxy_count: int = field(default_factory=lambda: _env_int("TRUSTED_PROXY_COUNT", 0))
    trusted_proxy_networks: list[Network] = field(default_factory=lambda: _env_networks("TRUSTED_PROXY_NETWORKS"))
    # The edge's own client-address header, for example cf-connecting-ip. Empty: use X-Forwarded-For.
    client_ip_header: str = field(default_factory=lambda: os.environ.get("CLIENT_IP_HEADER", "").lower())

    # The in-app IP limit exists to measure what the edge saves (ip-limit-at-the-edge).
    app_ip_limit_enabled: bool = field(default_factory=lambda: _env_bool("APP_IP_LIMIT_ENABLED", False))
    app_ip_limit: TokenBucketConfig = field(
        default_factory=lambda: TokenBucketConfig(
            capacity=_env_int("APP_IP_LIMIT_BURST", 40),
            refill_tokens=_env_int("APP_IP_LIMIT_RATE", 20),
            period_ms=_env_int("APP_IP_LIMIT_PERIOD_MS", 1000),
        )
    )
    # The looser second limit per IPv6 /56 (ip-limit-at-the-edge/ipv6-coarse-prefix-limit).
    app_ip_coarse_limit: TokenBucketConfig = field(
        default_factory=lambda: TokenBucketConfig(
            capacity=_env_int("APP_IP_COARSE_LIMIT_BURST", 200),
            refill_tokens=_env_int("APP_IP_COARSE_LIMIT_RATE", 100),
            period_ms=_env_int("APP_IP_LIMIT_PERIOD_MS", 1000),
        )
    )
    app_ip_limit_max_keys: int = field(default_factory=lambda: _env_int("APP_IP_LIMIT_MAX_KEYS", 100_000))

    def __post_init__(self) -> None:
        if self.trusted_proxy_count < 0:
            raise ValueError("TRUSTED_PROXY_COUNT must be 0 or more")
        if self.trusted_proxy_count > 0 and not self.trusted_proxy_networks:
            raise ValueError(
                "TRUSTED_PROXY_COUNT is set but TRUSTED_PROXY_NETWORKS is empty: list the exact "
                "addresses of the proxies in front of the app, or every peer could forge its address"
            )
