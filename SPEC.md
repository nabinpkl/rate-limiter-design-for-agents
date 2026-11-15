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

Planned tree:

```
skills/rate-limiter-design/
  SKILL.md
  coverage-map.md            (exists)
  questions.md
  common-checks.md
  choosing-the-numbers.md
  blueprint-template.md
  steps/1-ip-limit-at-the-edge.md ... 5-llm-token-budget.md
site/                         Next.js app, deployed to Vercel
  app/  sim/  scenes/
vectors/
  token-bucket.json  token-bucket-debt.json  concurrency-limit.json
  fixed-window.json  sliding-window-counter.json
reference/
  pyproject.toml  compose.yaml  nginx/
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
audit checks. Common checks (section 4) apply to every step and are not
repeated here. When a step file is written, its must-haves section becomes the
only home of that list, and the list in this section is replaced by a link to
the step file.

The evidence behind the designs and must-haves is in
[docs/research/rate-limiting-failure-modes.md](docs/research/rate-limiting-failure-modes.md):
each failure mode there names the slugs it supports. A step file cites the
primary sources directly, never the research file, because the skill folder
links to nothing in this repository.

### 3.1 `ip-limit-at-the-edge`

- **Layer.** The CDN, WAF or gateway. A flood rejected in the app still costs
  a connection, request parsing and a worker for each rejection, so the app
  spends its CPU on the traffic it is refusing. The measured run shows the
  difference.
- **Client IP.** With a proxy in front, the socket address is the proxy.
  The client IP comes from the forwarded header, counted from the right by
  the number of trusted proxies, or from the edge's own header (for example
  Cloudflare's `CF-Connecting-IP`). The leftmost entry is set by the client
  and is never trusted.
- **Origin access.** The origin accepts traffic only from the edge. Without
  this, an attacker calls the origin directly and the edge limit does nothing.
  Mutual TLS from the edge, a tunnel or a private network is stronger than an
  IP allowlist of edge ranges, and the origin's address is changed after the
  move behind the edge, because the old one is already known.
- **Shared IPs.** An office, a university or a mobile carrier puts many users
  behind one IPv4 address, so the IP limit is set high enough for a shared
  address and requests with a verified identity are not counted against it.
  The per-identity limit (`identity-limit-one-server`) is the strict one.
- **IPv6.** An end site gets at least one /64 and usually more (a /56 is the
  common home allocation), so one subscriber can rotate across 256 or more
  /64 prefixes. IPv6 clients are keyed by /64, and a second, looser limit
  counts them by /56. Before any prefix is applied, an IPv4-mapped IPv6
  address (`::ffff:192.0.2.1`) is converted to its IPv4 form and keyed as
  IPv4. Without the conversion, every IPv4 client on a dual-stack server falls
  into one IPv6 bucket (express-rate-limit advisory GHSA-46wh-pxpv-q5gq).
- **Algorithm.** Whatever the edge provides, and edges differ: nginx
  `limit_req` is a leaky bucket, AWS API Gateway a token bucket, Cloudflare a
  sliding window approximation. Where an edge offers only windows, the
  sliding window counter is preferred; the `window-edge` scene shows a fixed
  window admitting up to twice its limit across a boundary.
- **Not a quota.** Edge limits are approximate by design (counted per data
  center or per node). They protect servers and never enforce a paid
  allowance or a spend cap.
- **Reference.** nginx `limit_req` runs in Compose as the local edge. A
  Cloudflare rule is described in the step file and is not verified against a
  live account.
- **Limit of the step.** An IP limit stops one noisy source. It does not stop
  an attacker with many IPs (coverage map: `distributed-sources`).

Must-haves:

| Slug | Met when |
|---|---|
| `edge-enforces-ip-limit` | The per-IP limit is configured at the CDN, WAF or gateway, not in the app process |
| `client-ip-from-trusted-hop` | The client IP is the edge's own header or the forwarded-header entry counted from the right by the number of trusted proxies, with ports and brackets parsed off; the leftmost entry is never used |
| `origin-accepts-edge-only` | The origin rejects traffic that did not come through the edge (edge IP ranges, an authenticated origin pull, or a private network) |
| `shared-ip-headroom` | The IP limit is sized for a shared address, and requests with a verified identity are not counted against it |
| `ipv4-mapped-normalized` | An IPv4-mapped IPv6 address is converted to IPv4 before any prefix is applied |
| `ipv6-grouped-by-64` | Native IPv6 clients are keyed by their /64 prefix |
| `ipv6-coarse-prefix-limit` | A second, looser limit counts IPv6 clients by /56, so rotating across /64 prefixes still meets a limit |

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

| Slug | Met when |
|---|---|
| `key-from-verified-identity` | The limiter key is the identity after verification, never a raw header value |
| `ip-check-before-auth` | A per-IP check runs before key verification |
| `cached-key-lookup` | Key to plan lookups go through a short-lived cache, not the database on every request |
| `failed-lookup-limit` | Failed key verifications are limited per IP |
| `atomic-shared-count` | Read, decision and write are one atomic step shared by every worker and thread |
| `cost-per-route` | Each route's cost reaches the limiter, heavy routes cost more than 1, and a cost above the capacity is rejected with a clear error |
| `limit-from-plan` | The limit applied is chosen by the caller's plan |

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

| Slug | Met when |
|---|---|
| `store-clock` | The script reads the store's clock (Redis `TIME`), not the instance's |
| `elapsed-floor-zero` | A clock that steps back adds no tokens and removes none, on that call or any later one: the stored refill time never moves back |
| `store-timeout` | The store call has an explicit client timeout in tens of milliseconds, and a timeout is handled as a store outage |
| `outage-behavior-per-route` | Each route is assigned one of open, closed or local fallback, used on a store timeout, a store error or an exception in the limiter code; the local fallback is sized as the limit divided by the expected instance count |
| `outage-counted` | Every request decided under an outage behavior is counted in a metric |
| `no-evicting-store` | The limiter's Redis runs `maxmemory-policy noeviction`, is not shared with a cache, and handles an out-of-memory write error as a store outage |
| `keys-expire` | Every limiter key expires after its full refill time plus a margin, computed with a ceiling and never zero |
| `all-or-nothing-limits` | Limits in one store are checked and consumed in one call; limits in different stores are checked cheapest first and earlier ones are refunded on a later rejection |
| `service-scoped-keys` | A limit private to one service has the service name in its key; a shared limit uses a shared prefix |
| `limit-scoped-keys` | Every key carries the name of its limit (route or policy) as well as the caller |
| `lua-safe-integer-range` | Elapsed time is clamped to the full refill time before it is multiplied, and a limit whose capacity in thousandths times its period in milliseconds reaches 2^53 is rejected at configuration time |
| `caller-not-a-metric-label` | No metric has the caller's key as a label value |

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

| Slug | Applies to | Met when |
|---|---|---|
| `durable-ledger` | Both | Quota state lives in a durable database, not in the rate limiter's store |
| `event-per-charge` | Both | Every charge and refund writes a usage event with tenant, period, cost, kind and request ID |
| `idempotent-charge` | Both | A unique index on tenant and idempotency key stops a retried request from being charged twice |
| `idempotency-stores-outcome` | Both | The idempotency record stores the first outcome; a retry replays it (a refunded failure included), a retry during the first attempt gets 409, a different body under the same key gets 422 |
| `charge-outside-request-transaction` | Both | The charge commits in its own short transaction, never one held open while the request runs |
| `refund-on-failure` | Both | A request whose work fails writes a refund event |
| `period-rule` | Both | The period is calendar month in UTC and a charge belongs to the period it is made in |
| `quota-read-at-charge-time` | Both | The quota is read when charging, so an upgrade applies at once |
| `rate-limit-before-quota` | Both | The rate limit runs before the ledger charge |
| `ledger-outage-behavior` | Both | Each route defines what happens when the ledger is unavailable, per the hard and soft table |
| `conditional-charge` | Hard | The counter update only succeeds while `used + cost <= quota` |
| `overage-ceiling` | Soft | A hard ceiling (default twice the quota) stops unbounded overage |
| `threshold-events` | Soft | Events fire at 80% and 100% of the quota |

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

| Slug | Met when |
|---|---|
| `rate-and-allowance-separate` | Tokens per minute are limited in Redis and tokens per period in the `quota-ledger` ledger |
| `estimate-before-call` | The input token estimate is charged before the upstream call |
| `settle-actual-usage` | Actual usage reported by the upstream is settled after the call |
| `admit-above-zero` | A request is admitted only while the balance is above zero |
| `max-tokens-cap` | Every upstream call sets the plan's `max_tokens` cap |
| `concurrency-per-caller` | Requests in flight per caller are limited, and a slot is released when its stream ends |
| `slots-are-leases` | A slot expires without renewal and is renewed while its stream runs |
| `settle-on-any-end` | Settlement runs on every stream end: completion, error, timeout or client disconnect |
| `cancel-on-disconnect` | A client disconnect cancels the upstream call |
| `hard-quota-stops-new-requests` | Under a hard quota, no new request starts once the allowance is used |

## 4. Common checks

`common-checks.md` has the checks that apply to every step. Each check is
referred to by its slug:

- **`log-only-rollout`.** A new limit first runs in a mode that records what it
  would reject and rejects nothing. Enforcement starts after the would-reject
  rate has been reviewed. A log-only limit is evaluated beside the enforced
  limits and never stops them from running: in Envoy and nginx a log-only
  match has short-circuited or changed enforcement. The rollout test sends
  traffic that a log-only and an enforced limit both match, and checks that
  the enforced one still rejects.
- **`recorded-reason-for-each-limit`.** Each limit has a recorded reason. `choosing-the-numbers.md`
  gives the method: the server-side ceiling from measured capacity, the
  per-caller rate from the observed distribution of real callers (well above
  the 99th percentile of legitimate use), and burst capacity from the largest
  legitimate burst (a page load, a batch job start).
- **`rejection-response`.** A caller limit answers 429; overload shedding
  answers 503. `Retry-After` is in delay seconds with jitter, never an HTTP
  date or a reset instant shared by every caller. The body has a
  machine-readable error type that separates a rate limit from a quota, and
  the request ID; a quota rejection that cannot clear soon says so instead of
  inviting a retry. The `RateLimit` and `RateLimit-Policy` headers follow the
  IETF draft current at build time, and the kit records which revision. The
  partition key in the RateLimit headers never contains a raw API key or user ID.
  Edge and gateway defaults are checked, not assumed: nginx `limit_req` and
  ASP.NET Core answer 503 and an HAProxy deny answers 403 unless configured,
  and several libraries send no `Retry-After` and no current-draft headers
  by default. The partition key is an opaque value per policy, never a hash
  of the caller's key, because a hash of a small key space can be reversed.
- **`rejections-not-cached`.** Two parts. A 429 or shedding 503 has
  `Cache-Control: no-store`. CDN and proxy cache rules do not cache 4xx and
  503 responses on limited routes: a status code TTL, a "cache everything"
  rule or nginx `proxy_cache_valid any` with ignored headers overrides
  `no-store`, and then one caller's rejection is served to others.
- **`limit-change-staged`.** A change to limits, keys or limiter code is
  rolled out like a deploy: validated before it propagates, staged by
  percentage, and behind a switch that turns enforcement off without a
  deploy. An invalid configuration falls back to the last valid one.
- **`rejected-requests-counted-policy`.** Each limit states whether rejected
  and failed requests consume from it, and the published documentation says
  the same. Libraries decide this silently and differently: a token bucket
  does not deduct on rejection, while a window counter that increments first
  counts every rejected request.
- **`empty-key-decided`.** The design states what a request with no key gets
  (no client IP, no identity): it is rejected, or counted under one explicit
  shared key with its own limit. It never skips the limit silently, which is
  nginx's and Spring Cloud Gateway's behavior for an empty key unless
  configured.
- **`inbound-limit-rejects-not-waits`.** On inbound traffic the limiter
  rejects at once with `Retry-After`, and the client waits. Waiting in the
  server holds a worker per waiting request and turns a flood into a queue.
  Several JVM, .NET and Node limiters default to waiting or have a queue
  setting, so the audit checks it. Waiting belongs to outbound shaping
  (coverage map: `outbound-third-party`), where the queue has a bound and a
  deadline.
- **`health-and-internal-exempt`.** Health checks and internal callers are exempt or have
  their own limits.
- **`decisions-counted-and-logged`.** Decisions are counted by route, plan and outcome.
  Each rejection is logged with key, limit, route and request ID.
- **`limits-in-config`.** No limit is a literal in route code.
- **`time-passed-in`.** Time is passed in to the algorithm.

## 5. Skill

### 5.1 Modes

- **Design mode.** The skill reads the target's code first (framework, worker
  count, deployment files, existing Redis or database, authentication), asks
  only the intake questions the code did not answer, and maps the answers to
  path steps and to listed entries. For each matched step, the blueprint
  applies that step's must-haves. For each matched listed entry, the blueprint
  says that the kit does not cover the situation, quotes the entry, and
  applies the built parts the entry names under Reuse.
- **Audit mode.** The skill reads the actual defaults of whatever library or
  proxy the target uses (where state lives, store failure behavior, timeout,
  proxy trust for the client IP, status code, headers, waiting or
  rejecting), because a configured limiter often misses must-haves through
  its defaults alone. The skill infers the steps from the code and reports every
  must-have and common check with one of four verdicts: met, missed, not
  applicable, or cannot verify from the code. The fourth verdict covers
  anything configured outside the repository, such as CDN rules, and comes
  with the question to ask the owner. The audit also lists the coverage map
  entries that match the system and that no code handles.

Every blueprint and audit report records the intake answers and the kit's
version, so a later run can tell what has changed.

### 5.2 Intake questions

| # | Question | Leads to |
|---|---|---|
| Q1 | What is being protected? (several allowed) | Server from floods: `ip-limit-at-the-edge`. Fairness between callers: `identity-limit-one-server`, `distributed-limit`. A paid allowance: `quota-ledger`. Upstream spend or LLM use: `llm-token-budget`. Credentials, heavy routes, outbound calls and the rest: the matching listed entry. |
| Q2 | Who is the caller? | Anonymous: `ip-limit-at-the-edge` only. API key or account: `identity-limit-one-server`. Organization with many users: `org-and-user-hierarchy`. |
| Q3 | What window does the limit have, and is it hard or soft? | Seconds to minutes: rate limit. Day or month: `quota-ledger`, with the hard or soft column of its table. |
| Q4 | Is a request's cost fixed, weighted per route, or known only afterward? | Fixed: cost 1. Weighted: `identity-limit-one-server` cost. Afterward: `llm-token-budget`. |
| Q5 | Where does the code run? (one server and its worker count, several instances, serverless or edge functions, Kubernetes, more than one region) | One server: `identity-limit-one-server`. Several instances: `distributed-limit`. The others: `distributed-limit` plus `serverless-functions`, `kubernetes` or `multi-region`. |
| Q6 | What already exists? (CDN or WAF, gateway, Redis, Postgres) | Where `ip-limit-at-the-edge` runs, and which stores are available. |
| Q7 | Which is worse on this route: rejecting a good request, or admitting one over the limit? | The store outage behavior in `distributed-limit`, per route. |
| Q8 | How many active callers, what peak request rate, and what share comes from the largest caller? | The row of the coverage map's scale table, and `hot-key` when one caller dominates. |

## 6. Algorithms and vectors

An algorithm is implemented only where a step uses it: token bucket in Python,
Lua and TypeScript; token bucket with debt in Python, Lua and TypeScript;
concurrency limit in Python, Lua and TypeScript; fixed window and sliding window counter in TypeScript only, for the `ip-limit-at-the-edge` scenes.

All implementations use integer arithmetic so that Python, Lua and TypeScript
agree exactly, within the range in `distributed-limit/lua-safe-integer-range`
(every intermediate value below 2^53, because Lua and TypeScript numbers are
doubles): time in whole milliseconds, tokens in thousandths of a token,
and the refill given as tokens per period in milliseconds. Tokens added are
`floor(elapsed_ms * refill_tokens * 1000 / period_ms)` and retry-after is the
ceiling of the inverse.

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
  client, `psycopg`, pytest. Each dependency is vetted when it is added.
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
- **Load test.** An async httpx script that sends a fixed pattern and prints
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
