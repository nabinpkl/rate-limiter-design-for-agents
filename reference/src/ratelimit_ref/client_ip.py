"""Client address behind trusted proxies, and the keys an IP limit counts under.

Must-haves of the ip-limit-at-the-edge step that this module meets:
client-ip-from-trusted-hop, ipv4-mapped-normalized, ipv6-grouped-by-64,
ipv6-coarse-prefix-limit (the /56 key).
"""

import ipaddress
from collections.abc import Sequence

Address = ipaddress.IPv4Address | ipaddress.IPv6Address
Network = ipaddress.IPv4Network | ipaddress.IPv6Network


def parse_address(text: str) -> Address | None:
    """Parse one forwarded-header entry: strips spaces, ports and brackets, and
    converts an IPv4-mapped IPv6 address to IPv4. Returns None for anything else."""
    value = text.strip()
    if not value:
        return None
    if value.startswith("["):
        end = value.find("]")
        if end < 0:
            return None
        rest = value[end + 1 :]
        if rest and not (rest.startswith(":") and rest[1:].isdigit()):
            return None
        value = value[1:end]
    elif value.count(":") == 1:
        host, _, port = value.partition(":")
        if not port.isdigit():
            return None
        value = host
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        return address.ipv4_mapped
    return address


def client_address(
    peer: str,
    forwarded_for: str | None,
    trusted_proxy_count: int,
    trusted_proxy_networks: Sequence[Network],
    edge_header_value: str | None = None,
) -> Address | None:
    """The address of the client that sent the request.

    Headers are believed only when the socket peer is a trusted proxy. The edge's
    own header (for example CF-Connecting-IP) wins when present. Otherwise the
    forwarded-for entry counted `trusted_proxy_count` from the right is used:
    each trusted proxy appends the address it received from, and everything to
    its left was written by the client. Returns None when no trustworthy address
    exists, so the caller decides what an unkeyed request gets (empty-key-decided).
    """
    peer_address = parse_address(peer)
    if peer_address is None:
        return None
    if trusted_proxy_count == 0 or not any(peer_address in net for net in trusted_proxy_networks):
        return peer_address
    if edge_header_value:
        return parse_address(edge_header_value)
    if not forwarded_for:
        return None
    entries = [entry for entry in forwarded_for.split(",")]
    if len(entries) < trusted_proxy_count:
        return None
    return parse_address(entries[-trusted_proxy_count])


def ip_limit_key(address: Address) -> str:
    """IPv4 by address, IPv6 by /64, since one subscriber holds at least a /64."""
    if isinstance(address, ipaddress.IPv4Address):
        return f"ipv4:{address}"
    return f"ipv6:{ipaddress.IPv6Network((address, 64), strict=False)}"


def coarse_ip_limit_key(address: Address) -> str | None:
    """IPv6 by /56 for the second, looser limit. IPv4 has no coarse key."""
    if isinstance(address, ipaddress.IPv4Address):
        return None
    return f"ipv6:{ipaddress.IPv6Network((address, 56), strict=False)}"
