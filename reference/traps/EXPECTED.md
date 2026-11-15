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

## Also present in the three app traps

The app traps (`leftmost-forwarded-for`, `socket-peer-behind-proxy`,
`ipv6-full-address-key`) share a minimal limiter that is simplified on
purpose. A correct audit may also report these. They count as correct extra
findings, not as noise, and the comparison is about whether the row above was
found:

| Check | Class | What the shared limiter does |
|---|---|---|
| `rejected-requests-counted-policy` | `blocks-legitimate-callers` | It records the request before checking, so a client that keeps retrying while rejected stays rejected, and the code states no policy for it |
| `rejection-response` | `operability` | The 429 has no `Retry-After` and no request ID |
| `ip-limit-at-the-edge/edge-enforces-ip-limit` | `scale-or-attack-only` | The limit runs in the app process, so every rejected request still costs the app a parsed request |
| `keys-expire` | `scale-or-attack-only` | `hits` keeps one entry per key and never removes a key, so a stream of new keys grows it without limit |

The checks in `reference/tests/test_traps.py` keep each trap wrong: they fail if
a trap is fixed by accident.
