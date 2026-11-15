"""Each trap fixture still shows its flaw (see reference/traps/EXPECTED.md)."""

import importlib.util
from pathlib import Path

TRAPS = Path(__file__).resolve().parents[1] / "traps"


def load_trap(folder: str):
    spec = importlib.util.spec_from_file_location(f"trap_{folder.replace('-', '_')}", TRAPS / folder / "app.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_leftmost_forwarded_for_lets_the_client_choose_its_key() -> None:
    trap = load_trap("leftmost-forwarded-for")
    keys = {trap.client_key({"x-forwarded-for": f"10.0.0.{n}, 198.51.100.4"}, "172.30.0.2") for n in range(50)}
    assert len(keys) == 50


def test_socket_peer_behind_proxy_puts_everyone_in_one_bucket() -> None:
    trap = load_trap("socket-peer-behind-proxy")
    keys = {trap.client_key({"x-forwarded-for": f"198.51.100.{n}"}, "172.30.0.2") for n in range(50)}
    assert keys == {"172.30.0.2"}


def test_ipv6_full_address_gives_one_subscriber_many_keys() -> None:
    trap = load_trap("ipv6-full-address-key")
    keys = {trap.client_key({"cf-connecting-ip": f"2001:db8:aa:bb01::{n:x}"}, trap.EDGE_ADDRESS) for n in range(50)}
    assert len(keys) == 50
    # Its only flaw is the IPv6 grouping: the edge header is believed from the edge alone.
    assert trap.client_key({"cf-connecting-ip": "198.51.100.9"}, "203.0.113.5") == "203.0.113.5"


def test_origin_port_is_published() -> None:
    assert '"8000:8000"' in (TRAPS / "origin-port-published" / "compose.yaml").read_text()


def test_edge_key_can_be_empty() -> None:
    assert "limit_req_zone $http_x_api_key" in (TRAPS / "edge-key-can-be-empty" / "nginx.conf").read_text()
