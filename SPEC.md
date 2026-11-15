# SPEC: rate-limiter-design-for-agents

Status: draft 2, 2026-11-15. It covers the v0 scope in [PRD.md](PRD.md).
Draft 2 replaces the seven parallel scenarios of draft 1 with a five-step path
built one step at a time, and moves every situation that is not built into the
[coverage map](skills/rate-limiter-design/coverage-map.md).

## 1. Parts and their single sources

| Part | Folder | Has | Reads from |
|---|---|---|---|
| Skill and catalog | `skills/rate-limiter-design/` | The coverage map, intake questions, path steps, common checks, blueprint template | Itself only, because the folder is copied into other projects |
| Site | `site/` | A page per path step with its interactive scenes | The catalog's Markdown files and `vectors/` |
| Reference implementation | `reference/` | Running code, trap fixtures and the measured runs | `vectors/` |
| Test vectors | `vectors/` | Cases that every implementation of an algorithm must pass | Nothing |

There is no separate guide. The path steps, read in order on the site with
their scenes, are the deep dive ([ADR 0005](docs/adr/0005-site-renders-the-catalog.md)).

Tree (built parts as of `ip-limit-at-the-edge`; later steps add to it):

```
skills/rate-limiter-design/
  SKILL.md  overview.md  questions.md  failure-classes.md  common-checks.md
  choosing-the-numbers.md  blueprint-template.md  coverage-map.md
  steps/1-ip-limit-at-the-edge.md     (later: 2-identity-limit-one-server.md ...)
site/                                 Next.js app, deployed to Vercel
  app/  components/  features/catalog/  features/scenes/
  sim/                                algorithms and scenes, no framework imports
vectors/
  token-bucket.json  fixed-window.json  sliding-window-counter.json
reference/
  pyproject.toml  compose.yaml  compose.measure.yaml  Dockerfile  nginx/
  src/ratelimit_ref/  tests/  loadtest/  traps/
```

## 2. The path

v0 builds five steps. A step is finished only when all six of its pieces
exist: the step file with named must-haves, vectors for any new algorithm,
the reference code, a measured run, a scene on the site, and a trap fixture
that the audit must catch.

| Step | Reference code | Measured run | Scene |
|---|---|---|---|
| `ip-limit-at-the-edge` | nginx in front of the app as the local edge; trusted client IP in the app | A flood rejected at nginx against the same flood rejected in the app: app CPU time and latency of legitimate requests | `window-edge`, `shared-ip` |
| `identity-limit-one-server` | Verified API key, plan cache, token bucket in process and in a local Redis | Four workers with the in-process bucket against four workers with the shared bucket: requests admitted | `multi-worker` |
| `distributed-limit` | Lua script with the Redis clock, timeout, three behaviors for a store outage, a second API that shares a limit | Redis stopped during a run, once per outage behavior | `store-outage` |
| `quota-ledger` | Postgres ledger with hard and soft quotas | Concurrent charges at the limit: no overshoot for hard, recorded overage for soft; a retried request charged once; a retry after a refunded failure replays the failure | `rate-vs-quota` |
| `llm-token-budget` | A fake streaming LLM upstream, charge after the response, a concurrency limit per caller | Overshoot against the stated bound; a client that disconnects mid-stream is still charged | `unknown-cost` |

Everything else is listed, not built, in the coverage map.

## 3. Step designs

Each step file has these sections, in this order: situation, signals (intake
answers and code patterns that select the step), blueprint, must-haves
(each one checkable in code or config, and each with its own slug, for
example `identity-limit-one-server/key-from-verified-identity`), traps (each
with the symptom it produces), measured result, scene link, and the listed entries from
the coverage map that most often come next.

The designs below fix the direction. The step files have the full text.

Each design ends with its must-haves. A must-have is written in full as
`<step-slug>/<must-have-slug>`, and the "Met when" column is the condition an
audit checks. The "Class" column says how a design fails when the must-have
is missed (section 3.6). Common checks (section 4) apply to every step and are not
repeated here. When a step file is written, its must-haves section becomes the
only home of that list, and the list in this section is replaced by a link to
the step file.

The evidence behind the designs and must-haves is in
[docs/research/rate-limiting-failure-modes.md](docs/research/rate-limiting-failure-modes.md):
each failure mode there names the slugs it supports. A step file cites the
primary sources directly, never the research file, because the skill folder
links to nothing in this repository.

### 3.1 `ip-limit-at-the-edge`

Built. The design, must-haves, traps and measured result are in the step file,
[skills/rate-limiter-design/steps/1-ip-limit-at-the-edge.md](skills/rate-limiter-design/steps/1-ip-limit-at-the-edge.md).

### 3.2 `identity-limit-one-server`

- **Key.** The verified identity, never a raw header value. A limiter keyed on
  an unverified `x-api-key` header gives a fresh bucket to every random value.
- **Order of checks.** (1) A cheap per-IP check before authentication.
  (2) Key lookup through a short-lived cache of key to plan, so a flood does
  not reach Postgres on every request. (3) A limit on failed key lookups per
  IP. (4) The per-identity token bucket.
- **Counting.** The read, the decision and the write are one atomic step,
  shared by every worker and thread. An in-process bucket under four workers
  admits four times the limit. An in-process bucket used from threads (sync
  route handlers run in a thread pool) loses updates without a lock.
- **Algorithm.** Token bucket: capacity for bursts, a refill rate, and a cost
  per request so that heavy routes cost more. The cost has to reach the
  limiter: middleware and annotations often charge 1 whatever the route. A
  cost larger than the capacity is rejected with a clear error, never
  admitted on credit (credit is used on purpose only in `llm-token-budget`).
- **Store.** A Redis on the same server is enough at this step. Its script is
  the one `distributed-limit` hardens.
- **Limits.** From the plan, read from config or the database, never literals
  in route code.
- **Response.** 429 with `Retry-After` and the rate limit headers (see common
  checks).

Must-haves:

| Slug | Class | Met when |
|---|---|---|
| `key-from-verified-identity` | `standing-bypass` | The limiter key is the identity after verification, never a raw header value |
| `ip-check-before-auth` | `scale-or-attack-only` | A per-IP check runs before key verification |
| `cached-key-lookup` | `scale-or-attack-only` | Key to plan lookups go through a short-lived cache, not the database on every request |
| `failed-lookup-limit` | `scale-or-attack-only` | Failed key verifications are limited per IP |
| `shared-count` | `standing-bypass` | A caller has one count, shared by every worker, thread and instance that serves them |
| `atomic-count` | `concurrency-slip` | Read, decision and write are one atomic step |
| `cost-per-route` | `scale-or-attack-only` | Each route's cost reaches the limiter, heavy routes cost more than 1, a cost above the capacity is rejected with a clear error, and a cost below 1 is an error, never a credit |
| `limit-from-plan` | `operability` | The limit applied is chosen by the caller's plan |

### 3.3 `distributed-limit`

- **Clock.** The script reads Redis `TIME`. Instance clocks drift, and
  libraries that pass the caller's clock into a shared store (most of them)
  miss this by default. Elapsed time has a floor of zero, because the
  clock can step back after a failover and would otherwise remove tokens.
  The floor alone is not enough: the stored refill time is the later of the
  stored value and now, so it never moves back. A limiter that floors elapsed
  time and then stores the earlier time credits the same interval twice once
  the clock catches up (an open bug in Go's `x/time/rate`, also present in
  Traefik's and Spring Cloud Gateway's Redis scripts).
- **Integer range.** Redis runs Lua 5.1, whose only number is a double, so
  integer arithmetic is exact only below 2^53. Elapsed time is clamped to the
  time a bucket takes to refill from empty, which also covers a missing or
  zero stored time. A limit whose capacity in thousandths times its period in
  milliseconds reaches 2^53 (for example 100,000,000 tokens per day) is
  rejected when it is configured.
- **Timeout.** The Redis call has a short client timeout (default 50 ms),
  set explicitly, because library defaults are in seconds or absent. A
  slow store counts as a store outage; without a timeout it slows every
  request and triggers nothing.
- **Store outage.** One of three behaviors is chosen per route, and each
  occurrence is counted in a metric:
  1. open: admit the request (public reads);
  2. closed: reject the request (routes where one extra request costs money);
  3. local fallback: a strict in-process bucket per instance, sized as the
     limit divided by the expected instance count (the default for most
     routes).

  The same behavior applies when the limiter's own code raises, not only when
  the store times out, so a bug in the limiter takes the outage path instead
  of failing every request.
- **Redis instance.** Dedicated to limiting and run with `maxmemory-policy
  noeviction`. Eviction resets a counter without any error, and a dedicated
  instance still evicts under the `volatile-*` policies because every limiter
  key has a TTL. Managed Redis needs a custom parameter group: the ElastiCache
  default is `volatile-lru`. Under `noeviction` a full store rejects writes,
  and that error is handled as a store outage.
- **Script.** Redis 5.0 or later, so a script that reads `TIME` and then
  writes replicates its effects. A `NOSCRIPT` error reloads the script and
  retries once before it counts as an outage. Every key the script touches is
  passed in `KEYS`.
- **Expiry.** Every key expires after its full refill time plus a margin,
  computed with a ceiling and never zero. An expiry shorter than the refill
  time is a bypass: the key disappears and the bucket returns full.
- **State loss.** A failover loses recent writes and partly refills buckets.
  This is accepted for rate limits and is the reason quotas do not live here.
  The limiter never reads from a replica.
- **Several limits on one request.** All limits are checked and consumed in
  one script call, all or nothing, so a rejection by one limit does not
  consume from another. Limits kept in different stores are checked cheapest
  first, and a later rejection refunds the earlier ones.
- **Several APIs.** A limit that spans services uses a shared key prefix; a
  limit private to one service includes the service name in the key.
- **Key names.** Every key carries the name of its limit (the route or
  policy) as well as the caller. Two limits that share a key count each
  other's requests, a bug fixed in Traefik and reported against Spring Cloud
  Gateway and Rails.
- **Metrics.** Labels are route, plan and outcome. The caller's key goes in
  logs, never in a metric label, because one label value per caller exhausts
  the metrics system.

Must-haves:

| Slug | Class | Met when |
|---|---|---|
| `store-clock` | `concurrency-slip` | The script reads the store's clock (Redis `TIME`), not the instance's |
| `elapsed-floor-zero` | `concurrency-slip` | A clock that steps back adds no tokens and removes none, on that call or any later one: the stored refill time never moves back |
| `store-timeout` | `blocks-legitimate-callers` | The store call has an explicit client timeout in tens of milliseconds, and a timeout is handled as a store outage |
| `outage-behavior-per-route` | `blocks-legitimate-callers` | Each route is assigned one of open, closed or local fallback, used on a store timeout, a store error or an exception in the limiter code |
| `local-fallback-sized` | `scale-or-attack-only` | Where the local fallback is used, each instance's bucket is the limit divided by the expected instance count |
| `outage-counted` | `operability` | Every request decided under an outage behavior is counted in a metric |
| `no-evicting-store` | `scale-or-attack-only` | The limiter's Redis runs `maxmemory-policy noeviction`, is not shared with a cache, and handles an out-of-memory write error as a store outage |
| `keys-expire` | `standing-bypass` | Every limiter key expires after its full refill time plus a margin, computed with a ceiling and never zero |
| `all-or-nothing-limits` | `concurrency-slip` | Limits in one store are checked and consumed in one call; limits in different stores are checked cheapest first and earlier ones are refunded on a later rejection |
| `service-scoped-keys` | `blocks-legitimate-callers` | A limit private to one service has the service name in its key; a shared limit uses a shared prefix |
| `limit-scoped-keys` | `blocks-legitimate-callers` | Every key carries the name of its limit (route or policy) as well as the caller |
| `lua-safe-integer-range` | `scale-or-attack-only` | Elapsed time is clamped to the full refill time before it is multiplied, and a limit whose capacity in thousandths times its period in milliseconds reaches 2^53 is rejected at configuration time |
| `caller-not-a-metric-label` | `scale-or-attack-only` | No metric has the caller's key as a label value |

### 3.4 `quota-ledger`

Rate limit and quota are two systems. The rate limiter protects the server,
keeps approximate state that may be lost, and lives in Redis. The quota
enforces what the customer bought, must survive a failover, and lives in
Postgres.

- **Tables.** `usage_counter (tenant, period, used)` and `usage_event
  (tenant, period, idempotency_key, cost, kind, request_id, at)` with a unique
  index on tenant and idempotency key. The events are the audit record; the
  counter is their running total.
- **Charge.** One short transaction, separate from the request's own work:
  insert the event, then update the counter. The transaction never stays open
  while the request runs, or the tenant's row is locked for the whole request.
- **Retries.** A client that repeats a request with the same idempotency key
  hits the unique index and is not charged again. The idempotency record also
  stores the first outcome. A retry of a finished request replays it,
  including a failure that was refunded, so a retry never runs the work for
  free. A retry while the first attempt still runs gets 409, and a different
  request body under the same key gets 422 (the pattern of Stripe's API and
  the IETF Idempotency-Key draft).
- **Failures.** The charge happens before the work. If the work fails, a
  refund event reverses it. A crash between the two leaves the customer
  charged for one failed request; the event shows it, and the reconciliation
  job that would correct it is listed, not built
  (`quota-periods-and-credits`).
- **Period.** Calendar month in UTC. A charge belongs to the period in which
  it is made. Gateway "month" windows are usually 30-day spans aligned to
  the epoch or the first request, so they are never the billing period. An upgrade applies at once because the quota is read at charge
  time; a downgrade applies from the next period.
- **Hard and soft quotas** change the design as follows:

  | | Hard quota | Soft quota |
  |---|---|---|
  | At the limit | Reject with 429 and a `quota_exceeded` error type | Admit and record overage |
  | Counter update | Conditional: `SET used = used + cost WHERE used + cost <= quota` | Unconditional |
  | Accuracy needed at request time | Exact | Approximate is acceptable; counting can be batched |
  | Ledger unavailable | Reject (or admit under a small per-instance allowance) | Admit and record the charge later |
  | Also needed | A clear upgrade path in the error | Threshold events at 80% and 100%, a billing rule for overage, and a hard ceiling (default twice the quota) so a runaway client cannot spend without bound |

- **Order with `identity-limit-one-server` and `distributed-limit`.** The rate limit runs first because it is cheap and
  rejects most excess traffic before a database write.
- **Scale limit.** Every charge writes one row per tenant. A tenant with
  hundreds of charges per second needs allowance leases (`hot-key`).

Must-haves (the "Applies to" column says which quota kind needs each one):

| Slug | Class | Applies to | Met when |
|---|---|---|---|
| `durable-ledger` | `standing-bypass` | Both | Quota state lives in a durable database, not in the rate limiter's store |
| `event-per-charge` | `wrong-charge` | Both | Every charge and refund writes a usage event with tenant, period, cost, kind and request ID |
| `idempotent-charge` | `wrong-charge` | Both | A unique index on tenant and idempotency key stops a retried request from being charged twice |
| `idempotency-stores-outcome` | `wrong-charge` | Both | The idempotency record stores the first outcome, and a retry replays it (a refunded failure included) |
| `idempotency-conflicts-answered` | `scale-or-attack-only` | Both | A retry during the first attempt gets 409, and a different body under the same key gets 422 |
| `charge-outside-request-transaction` | `scale-or-attack-only` | Both | The charge commits in its own short transaction, never one held open while the request runs |
| `refund-on-failure` | `wrong-charge` | Both | A request whose work fails writes a refund event |
| `period-rule` | `wrong-charge` | Both | The period is calendar month in UTC and a charge belongs to the period it is made in |
| `quota-read-at-charge-time` | `wrong-charge` | Both | The quota is read when charging, so an upgrade applies at once |
| `rate-limit-before-quota` | `scale-or-attack-only` | Both | The rate limit runs before the ledger charge |
| `ledger-outage-behavior` | `blocks-legitimate-callers` | Both | Each route defines what happens when the ledger is unavailable, per the hard and soft table |
| `conditional-charge` | `wrong-charge` | Hard | The counter update only succeeds while `used + cost <= quota` |
| `overage-ceiling` | `standing-bypass` | Soft | A hard ceiling (default twice the quota) stops unbounded overage |
| `threshold-events` | `operability` | Soft | Events fire at 80% and 100% of the quota |

### 3.5 `llm-token-budget`

- **Two limits.** Tokens per minute in Redis (protects the upstream and the
  spend rate) and tokens per period in the `quota-ledger` ledger (the customer's
  allowance, hard or soft).
- **Cost after the fact.** A request is admitted when the balance is above
  zero. The input token estimate is charged before the call and the actual
  usage is settled after it. The balance may go below zero, and the caller is
  then rejected until the refill or the next period restores it.
- **Overshoot bound.** At most the plan's `max_tokens` cap times the caller's
  concurrent requests. Both the cap and a concurrency limit per caller are
  must-haves, because without them the bound does not exist.
- **Concurrency limit.** Each caller has a fixed number of slots in Redis. A
  request acquires a slot before the upstream call and releases it when the
  stream ends. A slot is a lease: it expires after a set time (default 60
  seconds) and the request renews it while the stream runs, so a crashed
  instance cannot hold a slot forever and a long stream does not lose its
  slot. Acquire removes expired leases, counts the rest and adds the new
  lease in one script call. A request rejected here gets a 429 and is not
  charged.
- **Streams.** Settlement runs when the stream ends for any reason, including
  a client disconnect, and the upstream call is cancelled on disconnect so it
  stops generating.
- **Hard quota here.** Exact enforcement is not possible when cost is unknown.
  A hard quota means no new request starts once the allowance is used. Where
  the bound is too loose, see `reservation-for-unknown-cost`.
- **Reference.** A fake upstream in Compose streams tokens and reports usage,
  so the step runs without a provider account.

Must-haves:

| Slug | Class | Met when |
|---|---|---|
| `rate-and-allowance-separate` | `operability` | Tokens per minute are limited in Redis and tokens per period in the `quota-ledger` ledger |
| `estimate-before-call` | `concurrency-slip` | The input token estimate is charged before the upstream call |
| `settle-actual-usage` | `standing-bypass` | Actual usage reported by the upstream is settled after the call |
| `admit-above-zero` | `standing-bypass` | A request is admitted only while the balance is above zero |
| `max-tokens-cap` | `standing-bypass` | Every upstream call sets the plan's `max_tokens` cap |
| `concurrency-per-caller` | `concurrency-slip` | Requests in flight per caller are limited, and a slot is released when its stream ends |
| `slots-are-leases` | `blocks-legitimate-callers` | A slot expires if it is not released, so a crashed request cannot hold it forever |
| `leases-renewed` | `scale-or-attack-only` | A request renews its lease while its stream runs, so a stream longer than the lease keeps its slot |
| `settle-on-any-end` | `standing-bypass` | Settlement runs on every stream end: completion, error, timeout or client disconnect |
| `cancel-on-disconnect` | `operability` | A client disconnect cancels the upstream call |
| `hard-quota-stops-new-requests` | `operability` | Under a hard quota, no new request starts once the allowance is used |

### 3.6 Failure classes and invariants

The six failure classes, the seven invariants and each step's bound on
overshoot are in
[skills/rate-limiter-design/failure-classes.md](skills/rate-limiter-design/failure-classes.md).
The class of each must-have is in the step designs above and, for a built step,
in its step file.

Research files in `docs/research/` written before the classes existed use the
slug `atomic-shared-count` for what is now `shared-count` and `atomic-count`.

## 4. Common checks

The fourteen checks that apply to every step, with their classes, conditions
and sources, are in
[skills/rate-limiter-design/common-checks.md](skills/rate-limiter-design/common-checks.md).

## 5. Skill

### 5.1 Modes

- **Design mode.** The skill reads the target's code first (framework, worker
  count, deployment files, existing Redis or database, authentication), asks
  only the intake questions the code did not answer, and maps the answers to
  path steps and to listed entries. For each matched step, the blueprint
  applies that step's must-haves: every `standing-bypass`,
  `blocks-legitimate-callers` and `wrong-charge` check, and the
  `concurrency-slip` and `scale-or-attack-only` checks whose conditions the
  intake answers meet. The rest are listed as "revisit when" with their
  conditions. For each matched listed entry, the blueprint
  says that the kit does not cover the situation, quotes the entry, and
  applies the built parts the entry names under Reuse.
- **Audit mode.** The skill reads the actual defaults of whatever library or
  proxy the target uses (where state lives, store failure behavior, timeout,
  proxy trust for the client IP, status code, headers, waiting or
  rejecting), because a configured limiter often misses must-haves through
  its defaults alone. The skill infers the steps from the code and reports every
  must-have and common check with one of four verdicts: met, missed, not
  applicable, or cannot verify from the code. Findings are sorted by class,
  most severe first, and the report says which of the seven invariants hold.
  A missed `scale-or-attack-only` check is reported with the condition under
  which it becomes needed, not as a defect, when the target is below that
  condition. The fourth verdict covers
  anything configured outside the repository, such as CDN rules, and comes
  with the question to ask the owner. The audit also lists the coverage map
  entries that match the system and that no code handles.

Every blueprint and audit report records the intake answers and the kit's
version, so a later run can tell what has changed.

### 5.2 Intake questions

The eight intake questions, each with a slug, what the code usually answers and
what each answer leads to, are in
[skills/rate-limiter-design/questions.md](skills/rate-limiter-design/questions.md).

## 6. Algorithms and vectors

An algorithm is implemented only where a step uses it: token bucket in Python,
Lua and TypeScript; token bucket with debt in Python, Lua and TypeScript;
concurrency limit in Python, Lua and TypeScript; fixed window and sliding window counter in TypeScript only, for the `ip-limit-at-the-edge` scenes.

All implementations use integer arithmetic so that Python, Lua and TypeScript
agree exactly, within the range in `distributed-limit/lua-safe-integer-range`
(every intermediate value below 2^53, because Lua and TypeScript numbers are
doubles). Time is in whole milliseconds, and the refill is given as tokens per
period in milliseconds. A token bucket holds credit in exact units: one token
is `period_ms` units, and each millisecond adds `refill_tokens` units. Refill is
therefore exact, and the stored time is simply the later of the stored value
and now. Remaining tokens are reported in thousandths, rounded down, and
retry-after in milliseconds, rounded up. The bound `capacity * period_ms * 1000`
below 2^53 covers every intermediate value.

An earlier draft added `floor(elapsed_ms * refill_tokens * 1000 / period_ms)`
thousandths per call and moved the stored time to now. That loses the
remainder on every call, so a caller who calls often under a slow refill rate
is starved: at one token per 3 seconds, a call every 2 ms adds nothing,
forever. The vector case "slow refill under frequent calls loses no
remainder" catches it.

The fixed window and the sliding window counter align windows to time zero,
do not count a rejected request, and treat a clock that steps back as the start
of the stored window. The sliding window counter compares
`previous * (window_ms - elapsed) + (current + cost) * window_ms` with
`limit * window_ms`, all in integers.

Vector files list operations with explicit times, so cases run without
sleeping:

```json
{
  "algorithm": "token-bucket",
  "cases": [
    {
      "name": "burst then refill",
      "config": { "capacity": 5, "refill_tokens": 1, "period_ms": 1000 },
      "ops": [
        { "t_ms": 0, "op": "take", "cost": 5,
          "expect": { "allowed": true, "remaining_milli": 0, "retry_after_ms": 0 } },
        { "t_ms": 400, "op": "take", "cost": 1,
          "expect": { "allowed": false, "remaining_milli": 400, "retry_after_ms": 600 } },
        { "t_ms": 200, "op": "take", "cost": 1,
          "expect": { "allowed": false, "remaining_milli": 400, "retry_after_ms": 600 } },
        { "t_ms": 1000, "op": "take", "cost": 1,
          "expect": { "allowed": true, "remaining_milli": 0, "retry_after_ms": 0 } }
      ]
    }
  ]
}
```

The third operation has an earlier time than the second: it is the case for a
clock that steps back, where elapsed time counts as zero. The fourth
operation detects a double credit: with the stored refill time kept at 400 ms,
600 ms of refill gives exactly one token, while an implementation that moved
the stored time back to 200 ms would report 200 thousandths left over. The
token bucket vector sets also have a case near the 2^53 bound, which a
configuration check must reject. The `op` field also
allows `settle` for the debt variant. The concurrency limit has its own
operations, each with a lease ID: `acquire` (expects allowed or rejected and
the slots in use), `renew` and `release`. Its cases include a lease that
expires without release, a renewed lease that outlives the expiry time, and a
release of a lease that has already expired. The Lua script takes the time as an
argument only when the test harness loads it with a test flag; production
reads Redis `TIME` ([ADR 0002](docs/adr/0002-shared-test-vectors.md)).

## 7. Site

- **Stack.** Next.js with TypeScript, deployed to Vercel. Versions and each
  dependency are checked when the site is scaffolded.
- **Pages.** A home page with the path and the three-problems table, one page
  per path step rendered from the step's Markdown file with its scenes
  embedded, and a page for the coverage map.
- **Simulation.** Plain TypeScript modules in `site/sim/`, with no framework
  imports, tested against `vectors/` with Node's built-in test runner. A
  scene is a seeded, deterministic run: a traffic pattern produces request
  times and costs, each lane's algorithm decides, and the page draws request
  marks on a shared time axis with a line for the algorithm's state.
- **Scenes.**

  | Scene | Step | Shows |
  |---|---|---|
  | `window-edge` | `ip-limit-at-the-edge` | A fixed window admitting twice its limit across a boundary, beside a sliding window counter |
  | `shared-ip` | `ip-limit-at-the-edge` | Forty office users and one abuser behind one IP under a per-IP limit, then with verified identities counted separately |
  | `multi-worker` | `identity-limit-one-server` | Four workers with private buckets beside four workers sharing one |
  | `store-outage` | `distributed-limit` | The same traffic through a store outage under open, closed and local fallback |
  | `rate-vs-quota` | `quota-ledger` | One month of traffic against a rate limiter lane and a quota meter, hard and soft |
  | `unknown-cost` | `llm-token-budget` | Requests whose cost appears when they finish, the balance going below zero, and the overshoot bound |

- **Controls.** Traffic pattern, limit, burst, seed, play, pause and scrub.
  Each scene has its own URL.
- **Theme and widths.** Light, dark and system themes. Lanes stack from phone
  to desktop width without horizontal page scroll.

## 8. Reference implementation

- **Stack.** Python 3.13 or later with uv, FastAPI, the `redis` asyncio
  client, `psycopg`, pytest, and aiohttp for the load tests. httpx was left
  out: its last release was 0.28.1 on 2024-12-06. Each dependency is vetted
  when it is added, and each Compose service is added with the step that first
  uses it.
- **Compose services.** `edge` (nginx), `api` (uvicorn, configurable worker
  count), `api2` (a second service for the `distributed-limit` step's shared limit), `redis`,
  `postgres`, `fake-llm`.
- **Package `ratelimit_ref`** (absolute imports): `algorithms/` (pure
  functions), `client_ip.py`, `identity.py` (key verification and plan
  cache), `stores/memory.py`, `stores/redis_store.py` with
  `token_bucket.lua` and `concurrency_limit.lua`, `outage.py` (the three store outage behaviors),
  `quota/ledger.py`, `llm_budget.py`, `settings.py` (every limit, URL, port
  and timeout), `app.py`.
- **Routes.**

  | Route | Step | Limits applied |
  |---|---|---|
  | `GET /public/ping` | `ip-limit-at-the-edge` | nginx per IP |
  | `GET /api/items` | `identity-limit-one-server`, `distributed-limit` | Pre-auth IP check, per-key token bucket |
  | `POST /api/reports` | `identity-limit-one-server` | Per-key token bucket at cost 10 |
  | `POST /api/metered` | `quota-ledger` | Token bucket, then the ledger charge |
  | `POST /api/chat` | `llm-token-budget` | Concurrency slot, tokens per minute, then the ledger |

- **Trap fixtures.** `reference/traps/` has one small, runnable wrong version
  per trap (for example the bucket keyed on the raw header, the in-process
  bucket under four workers, the charge inside the request's transaction).
  Audit mode is run against them.
- **Load test.** An async aiohttp script that sends a fixed pattern and prints
  admitted, rejected and the expected bound. Each step's measured run is one
  recipe in the justfile, and its output is written into the step file.

## 9. Decisions

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Shape of v0 | Five path steps, each built completely | Seven scenarios built in layers | A finished step is usable alone; the combinations of scenarios are too many to build. ADR 0004. |
| Situations not built | One line of substance each in the coverage map | Leaving them out, or building them thinly | An agent that meets one knows it is not covered and what to consider. ADR 0004. |
| Human deep dive | The site renders the step files | A separate guide | One source for each fact. ADR 0005. |
| Site stack | Next.js on Vercel | A static page without a build step | Matches the owner's frontend stack and renders the catalog as pages. ADR 0005. |
| Default algorithm | Token bucket | Fixed window | A stated burst cap, a steady rate, weighted cost. |
| Arithmetic | Integers | Floats | Three languages must agree exactly. ADR 0002. |
| Reference token bucket | Own Lua script | The `limits` library | `limits` has window strategies only. Blueprints recommend it for uniform-cost window limits. ADR 0003. |
| Store outage | Three behaviors, chosen per route | Open or closed, set globally | Most routes need neither extreme. |
| Quota charge | Charge first, refund on failure, idempotency key | Reserve, then commit | No reservation table or cleanup job; the cost is one known failure case. |
| Unknown cost | Charge after, balance may go negative | Reserve an estimate | Reserving `max_tokens` blocks callers who would have fit. |
| Concurrency limit | Built inside `llm-token-budget` as leases | Listed only, or a library | The overshoot bound depends on it. Leases cover a crashed instance and a long stream. No widely used library provides a shared per-caller limit with leases. |
| Local edge | nginx in Compose | No runnable edge | the `ip-limit-at-the-edge` step's claim about app CPU has to be measured. |

## 10. Situations not built

The full list, with what each one changes, is in the
[coverage map](skills/rate-limiter-design/coverage-map.md). It is part of the
skill so that it travels with it.
