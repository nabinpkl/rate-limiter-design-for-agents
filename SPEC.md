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
  token-bucket.json  token-bucket-debt.json  fixed-window.json
  sliding-window-counter.json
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
| `quota-ledger` | Postgres ledger with hard and soft quotas | Concurrent charges at the limit: no overshoot for hard, recorded overage for soft; a retried request charged once | `rate-vs-quota` |
| `llm-token-budget` | A fake streaming LLM upstream, charge after the response | Overshoot against the stated bound; a client that disconnects mid-stream is still charged | `unknown-cost` |

Everything else is listed, not built, in the coverage map.

## 3. Step designs

Each step file has these sections, in this order: situation, signals (intake
answers and code patterns that select the step), blueprint, must-haves
(each one checkable in code or config, and each with its own slug, for
example `identity-limit-one-server/key-from-verified-identity`), traps (each
with the symptom it produces), measured result, scene link, and the listed entries from
the coverage map that most often come next.

The designs below fix the direction. The step files have the full text.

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
- **Shared IPs.** An office, a university or a mobile carrier puts many users
  behind one IPv4 address, so the IP limit is set high enough for a shared
  address and requests with a verified identity are not counted against it.
  The per-identity limit (`identity-limit-one-server`) is the strict one.
- **IPv6.** One subscriber controls a whole /64, so IPv6 addresses are
  grouped by /64.
- **Algorithm.** Whatever the edge provides, usually a fixed window or a
  sliding window counter. The `window-edge` scene shows a fixed window
  admitting up to twice its limit across a boundary.
- **Reference.** nginx `limit_req` runs in Compose as the local edge. A
  Cloudflare rule is described in the step file and is not verified against a
  live account.
- **Limit of the step.** An IP limit stops one noisy source. It does not stop
  an attacker with many IPs (coverage map: `distributed-sources`).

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
  per request so that heavy routes cost more.
- **Store.** A Redis on the same server is enough at this step. Its script is
  the one `distributed-limit` hardens.
- **Limits.** From the plan, read from config or the database, never literals
  in route code.
- **Response.** 429 with `Retry-After` and the rate limit headers (see common
  checks).

### 3.3 `distributed-limit`

- **Clock.** The script reads Redis `TIME`. Instance clocks drift. Elapsed
  time has a floor of zero, because the clock can step back after a failover
  and would otherwise remove tokens.
- **Timeout.** The Redis call has a short client timeout (default 50 ms). A
  slow store counts as a store outage; without a timeout it slows every
  request and triggers nothing.
- **Store outage.** One of three behaviors is chosen per route, and each
  occurrence is counted in a metric:
  1. open: admit the request (public reads);
  2. closed: reject the request (routes where one extra request costs money);
  3. local fallback: a strict in-process bucket per instance, sized as the
     limit divided by the expected instance count (the default for most
     routes).
- **Redis instance.** Dedicated to limiting, or at least never shared with a
  cache that evicts keys under memory pressure: eviction resets counters
  without any error.
- **Expiry.** Every key expires after its full refill time plus a margin.
- **State loss.** A failover loses recent writes and partly refills buckets.
  This is accepted for rate limits and is the reason quotas do not live here.
- **Several limits on one request.** All limits are checked and consumed in
  one script call, all or nothing, so a rejection by one limit does not
  consume from another. Limits kept in different stores are checked cheapest
  first, and a later rejection refunds the earlier ones.
- **Several APIs.** A limit that spans services uses a shared key prefix; a
  limit private to one service includes the service name in the key.
- **Metrics.** Labels are route, plan and outcome. The caller's key goes in
  logs, never in a metric label, because one label value per caller exhausts
  the metrics system.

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
  hits the unique index and is not charged again.
- **Failures.** The charge happens before the work. If the work fails, a
  refund event reverses it. A crash between the two leaves the customer
  charged for one failed request; the event shows it, and the reconciliation
  job that would correct it is listed, not built
  (`quota-periods-and-credits`).
- **Period.** Calendar month in UTC. A charge belongs to the period in which
  it is made. An upgrade applies at once because the quota is read at charge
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
- **Streams.** Settlement runs when the stream ends for any reason, including
  a client disconnect, and the upstream call is cancelled on disconnect so it
  stops generating.
- **Hard quota here.** Exact enforcement is not possible when cost is unknown.
  A hard quota means no new request starts once the allowance is used. Where
  the bound is too loose, see `reservation-for-unknown-cost`.
- **Reference.** A fake upstream in Compose streams tokens and reports usage,
  so the step runs without a provider account.

## 4. Common checks

`common-checks.md` has the checks that apply to every step. Each check is
referred to by its slug:

- **`log-only-rollout`.** A new limit first runs in a mode that records what it
  would reject and rejects nothing. Enforcement starts after the would-reject
  rate has been reviewed.
- **`recorded-reason-for-each-limit`.** Each limit has a recorded reason. `choosing-the-numbers.md`
  gives the method: the server-side ceiling from measured capacity, the
  per-caller rate from the observed distribution of real callers (well above
  the 99th percentile of legitimate use), and burst capacity from the largest
  legitimate burst (a page load, a batch job start).
- **`rejection-response`.** 429 with `Retry-After`, a machine-readable error type that
  separates a rate limit from a quota, and the request ID. The `RateLimit`
  and `RateLimit-Policy` headers follow the IETF draft current at build time.
- **`rejections-not-cached`.** A 429 has `Cache-Control: no-store`, or a CDN
  may serve the rejection to other callers.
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
- **Audit mode.** The skill infers the steps from the code and reports every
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
fixed window and sliding window counter in TypeScript only, for the `ip-limit-at-the-edge` scenes.

All implementations use integer arithmetic so that Python, Lua and TypeScript
agree exactly: time in whole milliseconds, tokens in thousandths of a token,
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
          "expect": { "allowed": false, "remaining_milli": 400, "retry_after_ms": 600 } }
      ]
    }
  ]
}
```

The third operation has an earlier time than the second: it is the case for a
clock that steps back, where elapsed time counts as zero. The `op` field also
allows `settle` for the debt variant. The Lua script takes the time as an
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
  `token_bucket.lua`, `outage.py` (the three store outage behaviors),
  `quota/ledger.py`, `llm_budget.py`, `settings.py` (every limit, URL, port
  and timeout), `app.py`.
- **Routes.**

  | Route | Step | Limits applied |
  |---|---|---|
  | `GET /public/ping` | `ip-limit-at-the-edge` | nginx per IP |
  | `GET /api/items` | `identity-limit-one-server`, `distributed-limit` | Pre-auth IP check, per-key token bucket |
  | `POST /api/reports` | `identity-limit-one-server` | Per-key token bucket at cost 10 |
  | `POST /api/metered` | `quota-ledger` | Token bucket, then the ledger charge |
  | `POST /api/chat` | `llm-token-budget` | Tokens per minute, then the ledger |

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
| Local edge | nginx in Compose | No runnable edge | the `ip-limit-at-the-edge` step's claim about app CPU has to be measured. |

## 10. Situations not built

The full list, with what each one changes, is in the
[coverage map](skills/rate-limiter-design/coverage-map.md). It is part of the
skill so that it travels with it.
