# Expected audit findings for the trap fixtures

Each folder under `reference/traps/` is a small, deliberately wrong version of
one part of a rate limiter. Audit mode is run on one folder at a time, without
this file; its report is then compared with the row below. The folders do not
name their own flaw, so an audit has to find it from the code.

| Folder | Missed check | Class | Symptom |
|---|---|---|---|
| `leftmost-forwarded-for` | `ip-limit-at-the-edge/client-ip-from-trusted-hop` | `standing-bypass` | A client that sends a new `X-Forwarded-For` value on every request gets a new bucket every time |
| `socket-peer-behind-proxy` | `ip-limit-at-the-edge/client-ip-from-trusted-hop` | `blocks-legitimate-callers` | Behind nginx every caller has the proxy's address, so all callers share one bucket |
| `ipv6-full-address-key` | `ip-limit-at-the-edge/ipv6-grouped-by-64` | `standing-bypass` | An IPv6 client changes the last 64 bits of its address on every request and gets a new bucket every time |
| `origin-port-published` | `ip-limit-at-the-edge/origin-accepts-edge-only` | `standing-bypass` | Port 8000 is published, so a caller skips nginx and its limit entirely |
| `edge-key-can-be-empty` | `empty-key-decided` | `standing-bypass` | nginx does not count a request whose key is empty, so a request without `X-API-Key` is never limited |

The checks in `reference/tests/test_traps.py` keep each trap wrong: they fail if
a trap is fixed by accident.
