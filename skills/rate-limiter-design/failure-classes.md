# Failure classes and invariants

Every must-have and common check in this kit has one failure class. The class
says what goes wrong when the check is missed, whether it repairs itself, and
at what scale it starts to matter. Audit reports sort findings by class, most
severe first.

## Three kinds of going over a limit

- **Bounded slip.** A few requests over the limit, corrected by the next
  refill. Acceptable for a limit that protects a server.
- **Slip the caller controls.** A race admits as many extra requests as the
  caller sends in parallel. It looks like one or two requests at small scale,
  but a caller who tries chooses its size.
- **Standing bypass.** The limit does not exist for some caller or some moment,
  and nothing repairs it.

## Classes

From most to least severe:

| Class | When the check is missed | Repairs itself | Needed |
|---|---|---|---|
| `standing-bypass` | Some caller always has a way past the limit, or usage is never recorded | No | At any scale |
| `blocks-legitimate-callers` | The limiter rejects or slows callers who are inside their limit, or takes the API down | Often not | At any scale |
| `wrong-charge` | A customer is charged twice, charged for nothing, or not charged for work done; errors accumulate | No | Wherever a quota is paid for |
| `concurrency-slip` | A few requests over at low concurrency; as many as the caller sends in parallel when the caller tries | Yes, at the next refill | When callers are not trusted |
| `scale-or-attack-only` | Nothing at small scale; a failure at many callers, many instances, large limits or under a flood | Varies | When its condition holds, which the step file states |
| `operability` | No limit breaks; a failure becomes invisible, or a limit hard to change or test | Not applicable | When the team can afford it; `distributed-limit/outage-counted` at any scale |

## Invariants

A design is sound when these seven hold. Each names the checks that uphold it,
written without the step prefix.

- **`key-not-caller-chosen`.** Every request is counted under a key the caller
  cannot choose or omit. Upheld by `key-from-verified-identity`,
  `client-ip-from-trusted-hop`, `origin-accepts-edge-only`,
  `ipv6-grouped-by-64`, `empty-key-decided`.
- **`one-shared-count`.** A caller has one count, shared by every process that
  serves them. Upheld by `shared-count`, `atomic-count`, `limit-scoped-keys`,
  `service-scoped-keys`.
- **`state-outlives-refill`.** A key's state lasts at least one full refill, and
  the caller cannot reset it. Upheld by `keys-expire`, `no-evicting-store`,
  `elapsed-floor-zero`, `durable-ledger`.
- **`usage-always-recorded`.** Usage that happened is recorded however the
  request ended. Upheld by `settle-actual-usage`, `settle-on-any-end`,
  `idempotent-charge`, `idempotency-stores-outcome`, `event-per-charge`.
- **`failure-decided-and-visible`.** A limiter failure is a decided, counted
  state. It never silently turns the limit off and never takes the API down.
  Upheld by `store-timeout`, `outage-behavior-per-route`,
  `ledger-outage-behavior`, `outage-counted`.
- **`no-permanent-lockout`.** The limiter cannot lock out a caller who is
  inside their limit. Upheld by `slots-are-leases`,
  `health-and-internal-exempt`, `rejections-not-cached`,
  `enforcement-off-switch`, `rejected-requests-counted-policy`,
  `shared-ip-headroom`, `ipv4-mapped-normalized`.
- **`overshoot-bound-stated`.** The most a caller can exceed a limit by is a
  number the design states:

  | Step | Bound on overshoot |
  |---|---|
  | `ip-limit-at-the-edge` | Approximate by design. A fixed window admits up to twice its limit across a boundary; a limit counted per edge node or data center multiplies by their count. |
  | `identity-limit-one-server` | Zero with `shared-count` and `atomic-count`. Without `atomic-count`, the caller's parallel requests. |
  | `distributed-limit` | Zero while the store is up. After a failover, at most one bucket's capacity. Under the local fallback, the limit times actual over expected instances. Under the open behavior, unbounded for the length of the outage. |
  | `quota-ledger` | Zero for a hard quota. The overage ceiling for a soft quota. |
  | `llm-token-budget` | The `max_tokens` cap times the caller's slots. |

Steps not yet written as step files (`identity-limit-one-server`,
`distributed-limit`, `quota-ledger`, `llm-token-budget`) are summarized with
their status in [overview.md](overview.md).
