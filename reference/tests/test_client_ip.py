import ipaddress

import pytest

from ratelimit_ref.client_ip import (
    client_address,
    coarse_ip_limit_key,
    ip_limit_key,
    parse_address,
)

EDGE = ipaddress.ip_network("172.30.0.0/24")


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("203.0.113.7", "203.0.113.7"),
        (" 203.0.113.7 ", "203.0.113.7"),
        ("203.0.113.7:51234", "203.0.113.7"),
        ("2001:db8::1", "2001:db8::1"),
        ("[2001:db8::1]", "2001:db8::1"),
        ("[2001:db8::1]:443", "2001:db8::1"),
        ("::ffff:192.0.2.1", "192.0.2.1"),
        ("[::ffff:192.0.2.1]:80", "192.0.2.1"),
        ("unknown", None),
        ("", None),
        ("203.0.113.7:notaport", None),
        ("2001:db8::1:443", "2001:db8::1:443"),
    ],
)
def test_parse_address(text: str, expected: str | None) -> None:
    parsed = parse_address(text)
    assert (str(parsed) if parsed else None) == expected


def test_client_is_the_entry_added_by_the_trusted_proxy() -> None:
    # The client wrote "1.1.1.1"; the edge appended the address it saw.
    address = client_address("172.30.0.2", "1.1.1.1, 198.51.100.4", trusted_proxy_count=1, trusted_proxy_networks=[EDGE])
    assert str(address) == "198.51.100.4"


def test_two_trusted_proxies_count_two_from_the_right() -> None:
    address = client_address("172.30.0.2", "6.6.6.6, 198.51.100.4, 10.0.0.9", trusted_proxy_count=2, trusted_proxy_networks=[EDGE])
    assert str(address) == "198.51.100.4"


def test_peer_outside_trusted_networks_ignores_headers() -> None:
    address = client_address("203.0.113.50", "1.1.1.1", trusted_proxy_count=1, trusted_proxy_networks=[EDGE], edge_header_value="9.9.9.9")
    assert str(address) == "203.0.113.50"


def test_edge_header_wins_when_peer_is_trusted() -> None:
    address = client_address("172.30.0.2", "1.1.1.1, 172.30.0.9", trusted_proxy_count=1, trusted_proxy_networks=[EDGE], edge_header_value="198.51.100.4")
    assert str(address) == "198.51.100.4"


def test_fewer_entries_than_trusted_proxies_has_no_client() -> None:
    assert client_address("172.30.0.2", "198.51.100.4", trusted_proxy_count=2, trusted_proxy_networks=[EDGE]) is None


def test_missing_header_from_trusted_peer_has_no_client() -> None:
    assert client_address("172.30.0.2", None, trusted_proxy_count=1, trusted_proxy_networks=[EDGE]) is None


def test_unparseable_entry_at_the_trusted_position_has_no_client() -> None:
    assert client_address("172.30.0.2", "198.51.100.4, garbage", trusted_proxy_count=1, trusted_proxy_networks=[EDGE]) is None


def test_no_proxies_uses_the_socket_peer() -> None:
    assert str(client_address("198.51.100.4", "1.1.1.1", trusted_proxy_count=0, trusted_proxy_networks=[])) == "198.51.100.4"


@pytest.mark.parametrize(
    ("address", "key", "coarse"),
    [
        ("198.51.100.4", "ipv4:198.51.100.4", None),
        ("::ffff:198.51.100.4", "ipv4:198.51.100.4", None),
        ("2001:db8:aa:bb01::1", "ipv6:2001:db8:aa:bb01::/64", "ipv6:2001:db8:aa:bb00::/56"),
        ("2001:db8:aa:bb01:ffff:ffff:ffff:ffff", "ipv6:2001:db8:aa:bb01::/64", "ipv6:2001:db8:aa:bb00::/56"),
        ("2001:db8:aa:bbff::1", "ipv6:2001:db8:aa:bbff::/64", "ipv6:2001:db8:aa:bb00::/56"),
    ],
)
def test_limit_keys(address: str, key: str, coarse: str | None) -> None:
    parsed = parse_address(address)
    assert parsed is not None
    assert ip_limit_key(parsed) == key
    assert coarse_ip_limit_key(parsed) == coarse
