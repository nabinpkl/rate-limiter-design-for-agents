# SPEC: rate-limiter-design-for-agents

Status: draft, 2026-11-15. It covers the v0 scope in [PRD.md](PRD.md) and marks
v1 items where the design has to leave room for them.

## 1. Components and their single sources

The kit has four parts. Each fact has one home, and the other parts link to it.

| Part | Folder | Holds | Reads from |
|---|---|---|---|
| Skill and catalog | `skills/rate-limiter-design/` | Intake questions, scenarios, algorithms, audit checklist, blueprint template | Itself (it must work when copied elsewhere) |
| Guide | `guide/` | The narrative deep dive | Links to catalog files and visualizer scenes |
| Visualizer | `viz/` | The interactive simulation | `vectors/` for algorithm correctness |
| Reference implementation | `reference/` | Running code and the load test | `vectors/` for algorithm correctness |

`vectors/` holds test cases that all three algorithm implementations (Python,
Lua, JavaScript) must pass. See [ADR 0001](docs/adr/0001-catalog-lives-inside-the-skill.md)
and [ADR 0002](docs/adr/0002-shared-test-vectors.md).

Planned tree for v0:

```
skills/rate-limiter-design/
  SKILL.md
  questions.md
  blueprint-template.md
  audit-checklist.md
  scenarios/s1-public-endpoints.md ... s7-outbound-third-party.md
  algorithms/fixed-window.md ... concurrency-limit.md
guide/
  01-three-problems.md ... 06-docker-kubernetes-gateway.md
viz/
  index.html  styles.css  sim/*.js  scenes/*.js
vectors/
  token-bucket.json  fixed-window.json  sliding-window-counter.json ...
reference/
  pyproject.toml  compose.yaml
  src/ratelimit_ref/...
  tests/  loadtest/
```

## 2. Skill

### 2.1 Modes

- **Design mode.** Input: a target system (its code, or a description). The
  skill reads what it can from the code first (framework, worker count,
  deployment files, existing Redis or database, auth), asks only the intake
  questions the code did not answer, matches scenarios, and writes a blueprint
  from `blueprint-template.md`.
- **Audit mode.** Input: a codebase with a limiter. The skill infers the
  scenarios from the code and routes, then checks each must-have from
  `audit-checklist.md` and reports each as met, missed or not applicable, with
  file and line. It does not change code unless asked.

`SKILL.md` stays short: the two procedures and links to the other files, loaded
when a step needs them. It is written for a reader that has none of this
repository's context.

### 2.2 Intake questions

Eight questions at most. The code answers some of them, and the skill asks only
the rest. Each answer either selects scenarios or sets a blueprint field.

| # | Question | Answer leads to |
|---|---|---|
| Q1 | What is being protected? (several allowed) | Floods or scraping: S1. Fairness between callers: S2. A plan's allowance per period: S3. Credentials: S4. Heavy work per request: S5. LLM spend: S6. A provider's limit on our outbound calls: S7. |
| Q2 | Who is the caller? | Anonymous: key by IP (S1, S4). API key or user: key by that ID (S2, S3). An organization with many users: S8 in v1, with per-user limits in v0. |
| Q3 | What window does the limit have? | Seconds to minutes: a rate limiter with expiring state. Day or month: a quota ledger (S3). |
| Q4 | Does each request cost the same? | Yes: cost 1. A known weight per route: weighted token bucket. Known only after the response: reserve, then settle (S3, S6). |
| Q5 | How many processes, instances and regions run the service? | One process: in-memory is acceptable for development only. More than one: shared store. More than one region: per-region budgets (v1). |
| Q6 | What already exists? (CDN or WAF, gateway, Kubernetes, Redis, Postgres) | Places S1 at the edge if a CDN or WAF exists. Chooses the store. Sets whether a gateway carries the route-level caps. |
| Q7 | Which is worse, a wrongly rejected request or a request let through over the limit? | Rejected is worse: fail open, approximation accepted. Let through is worse: fail closed, exact counting. Set per route. |
| Q8 | Who changes limits, and how often? | Engineers, rarely: a config file. Product or sales, often, with per-customer overrides: a database table. |

### 2.3 Scenario file format

Every scenario file has the same sections, in this order, so the skill and the
audit can rely on them:

1. **ID and name.**
2. **Protects.** One sentence.
3. **Signals.** Intake answers and code patterns that select this scenario.
4. **Blueprint.** The fields below, each with the default and the answer that
   changes it:
   - key (and how it is derived);
   - layer (edge, gateway, app, worker);
   - algorithm (linked to its algorithm file);
   - store (none, process memory, Redis, Postgres);
   - limit shape (rate and burst, or allowance per period, or concurrency);
   - cost model;
   - fail mode when the store is unavailable;
   - response (status code, `Retry-After`, rate limit headers);
   - metrics and alerts.
5. **Must-haves.** Numbered, each one checkable in code or config. The audit
   checklist is built from these, by ID (`S4-M3`).
6. **Trade-offs.** How each intake answer changes the blueprint.
7. **Traps.** Failures seen in practice, each with the symptom it produces.
8. **Combines with.** Other scenarios that usually apply together, and the
   order the checks run in.
9. **Visualizer scene.** A link, where one exists.

### 2.4 Scenario summaries for v0

The full content is written in the scenario files. These summaries fix the
design direction.

| ID | Key | Layer | Algorithm | Store | Fail mode |
|---|---|---|---|---|---|
| S1 public endpoints | Client IP, IPv6 grouped by /64 | Edge, app only as a fallback | Fixed window or token bucket | Edge-managed, or Redis | Open |
| S2 plan tiers | API key or user ID | App | Token bucket | Redis | Open, with an alert |
| S3 quotas | Tenant and billing period | App | Ledger counter | Postgres | Closed for hard quotas, open for soft |
| S4 auth endpoints | Account, IP, and the account and IP pair | App | Sliding window counter, with increasing delay | Redis | Closed |
| S5 expensive endpoints | API key | App or worker queue | Concurrency limit plus weighted token bucket | Redis | Closed |
| S6 LLM token budgets | API key or tenant | App | Token bucket in tokens per minute, plus requests per minute | Redis, with S3 for the monthly budget | Closed |
| S7 outbound third-party | The provider account (one key shared by all instances) | Client side, before the call | Token bucket set below the provider's limit, plus a queue | Redis | Wait and retry, never drop |

Design points that differ from the common default, recorded here because the
scenario files depend on them:

1. **S3 counts successes.** A request reserves its cost, then commits it on
   success or refunds it on failure. A 5xx does not use up a customer's quota.
2. **S3 uses Postgres as the source of truth.** One conditional `UPDATE ... WHERE
   used + cost <= quota RETURNING used` performs the check and the increment.
   Redis may cache the counter only once one row is measurably hot, and the
   ledger stays authoritative.
3. **S4 does not lock accounts.** A lockout lets anyone who knows a username
   deny that user access. S4 slows attempts per account and blocks per IP and
   per account and IP pair instead. Responses are identical for unknown and
   known accounts.
4. **S5 limits concurrency first.** A rate limit of 10 per minute still allows
   10 exports running at once. The concurrency limit bounds work in flight; the
   rate limit bounds how often.
5. **S6 cannot know the cost up front.** It reserves an estimate (the request's
   `max_tokens` or a per-route default) and settles to the actual token count
   after the response, including streamed responses that end early.
6. **S7 is shaping, not policing.** The caller is our own code, so a request
   over the limit waits in a queue. It is dropped only when the queue's wait
   would exceed the caller's deadline. A `Retry-After` from the provider
   overrides the local bucket.

### 2.5 Audit checklist

Built from every scenario's must-haves, plus checks that apply to any limiter:

1. The limiter's state is shared by every process that serves the route
   (worker count and replica count read from deployment files).
2. The read and the write are one atomic operation (a Lua script or a single
   SQL statement, not a GET followed by a SET).
3. The timestamp comes from one clock: Redis `TIME` or the database, not each
   instance's clock.
4. Every key expires, or the in-memory map is bounded.
5. The client IP is read from a forwarded header only when the request came
   through a trusted proxy.
6. The fail mode when the store is unavailable is explicit per route and is
   counted in a metric.
7. A rejected request gets 429 (or 402 or 403 where the scenario says so),
   `Retry-After`, and rate limit headers.
8. Limits come from config or a database, not literals in route code.
9. Health checks and internal calls are exempt.
10. Rejections are counted per key and per route in metrics.

## 3. Algorithms

Each algorithm file has: how it works, the state it keeps per key, burst
behavior, its failure case, its Redis cost, and when a scenario picks it.

| Algorithm | Per-key state | v0 visualizer | v0 reference |
|---|---|---|---|
| Fixed window | Counter and window start | Yes | Yes |
| Sliding window log | Every timestamp in the window | Yes | No (shown to explain why it is avoided) |
| Sliding window counter | Two counters | Yes | Yes (S4) |
| Token bucket | Tokens and last refill time | Yes | Yes, in-process and Redis |
| Leaky bucket as a queue | Queue and drain rate | Yes | Yes (S7 in v1) |
| Concurrency limit | Count of requests in flight, with leases | No (v1 scene) | Yes (S5) |
| GCRA | One timestamp | v1 | v1 |

Token bucket is the default where a scenario has no reason to choose another:
it allows bursts up to a stated capacity, then a steady rate, and it supports
weighted costs.

### 3.1 Test vectors

Format of `vectors/<algorithm>.json`:

```json
{
  "algorithm": "token-bucket",
  "cases": [
    {
      "name": "burst then refill",
      "config": { "capacity": 5, "refill_per_sec": 1 },
      "requests": [
        { "t_ms": 0, "cost": 1, "allowed": true, "retry_after_ms": 0 },
        { "t_ms": 0, "cost": 5, "allowed": false, "retry_after_ms": 1000 }
      ]
    }
  ]
}
```

Time is given explicitly in milliseconds, so every implementation is a pure
function of `(state, now, cost)` and the cases run without sleeping. Each
implementation's test suite loads the same files.

## 4. Visualizer

- **Stack.** Static HTML, CSS and JavaScript ES modules, no build step and no
  dependencies. Served locally with `python3 -m http.server`; publishable as a
  static page.
- **Simulation.** A deterministic, seeded event simulation. A traffic pattern
  produces request times and costs; each selected algorithm decides allow,
  reject or delay; the page draws the result. The algorithms are the same
  functions the vectors test.
- **Layout.** A controls panel (algorithms, traffic pattern, limit, window or
  rate, burst, seed, play, pause, scrub), then one lane per algorithm. Each lane
  shows request marks (allowed, rejected, delayed) on a shared time axis and a
  line for the algorithm's state (tokens, counter, queue length). A summary row
  gives admitted, rejected and peak per second for each lane.
- **Scenes.** Preset configurations, each with a URL hash
  (`#scene=window-edge`):
  1. `compare`: all five algorithms on a burst pattern;
  2. `window-edge`: fixed window letting through twice its limit across a
     boundary, next to sliding window counter;
  3. `multi-worker`: four lanes, each with its own token bucket, and one lane
     with a shared bucket, on the same traffic;
  4. `weighted-cost`: token bucket with requests of cost 1 and cost 10.
- **Theme.** Colors as CSS custom properties, with light, dark and system
  modes and a toggle that stores the choice per viewer.
- **Widths.** Lanes stack and the time axis compresses from phone to desktop
  width, without horizontal page scroll.

## 5. Reference implementation

- **Stack.** Python 3.13 or later, managed with uv. FastAPI, `redis` (the
  asyncio client), `psycopg`, pytest. Each dependency is vetted when it is
  added.
- **Compose services.** `api` (uvicorn with a configurable worker count),
  `redis`, `postgres`.
- **Modules** (absolute imports, package `ratelimit_ref`):
  - `algorithms/`: pure functions per algorithm, tested against `vectors/`;
  - `stores/memory.py` and `stores/redis_store.py`, plus `token_bucket.lua`;
  - `quota/ledger.py`: reserve, commit and refund against Postgres;
  - `concurrency.py`: the in-flight limit with leases that expire;
  - `settings.py`: every limit, URL and threshold;
  - `app.py`: routes and the FastAPI dependencies that apply the limits.
- **Routes.**

  | Route | Scenario | Limit applied |
  |---|---|---|
  | `GET /public/ping` | S1 | Per IP, in the app as a stand-in for the edge |
  | `GET /api/items` | S2 | Per API key token bucket, rate from the key's plan |
  | `POST /api/metered` | S3 | S2 limit, then the quota ledger |
  | `POST /auth/login` | S4 | Per account, per IP, and per pair |
  | `POST /api/reports` | S5 | Concurrency limit, then weighted token bucket |

- **Redis script.** The token bucket in Lua reads the time with Redis `TIME`,
  updates tokens and the timestamp in one hash, sets `PEXPIRE` to the full
  refill time plus a margin, and returns allowed, remaining and retry-after.
  It is loaded once and called with `EVALSHA`.
- **Plans and API keys.** Seeded in Postgres. The plan's rate and quota come
  back with the API key lookup, in the same query.
- **Response headers.** `Retry-After` on every rejection, and `RateLimit` and
  `RateLimit-Policy` following the IETF httpapi draft. The current draft
  revision is checked when this is built.
- **Load test.** An async httpx script in `loadtest/`. It sends a fixed number
  of requests at a fixed rate against one key and prints admitted, rejected,
  and the limit that should have applied. Two runs are recorded in the guide:
  the in-process store with four workers, and the Redis store with four
  workers.

## 6. Considered and decided

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Default algorithm | Token bucket | Fixed window | Bursts with a stated cap match real API use, and weighted costs work. |
| Where the catalog lives | Inside the skill folder | A top-level `catalog/` | The skill is copied into other projects and must not depend on this repository. See ADR 0001. |
| Keeping three implementations in agreement | Shared vector files | One implementation called from the others | The visualizer needs to run without a server; the Lua script runs inside Redis. See ADR 0002. |
| Reference token bucket | Own Lua script | The `limits` library | `limits` provides window strategies, and the reference needs a weighted token bucket and shows the mechanism. Blueprints still recommend `limits` for uniform-cost window limits. See ADR 0003. |
| Clock | Redis `TIME` | Each instance's clock | Instances drift, and a clock that runs ahead hands out tokens. |
| Quota store | Postgres ledger | Redis counter | Quota state is billing state and must survive a failover. |
| Fail mode | Explicit per route, counted | One global setting | A public read route and a login route need opposite answers. |
| Visualizer stack | No build step | A framework with a bundler | The page is small and static, and every extra dependency is maintenance. |
| Deployment in v0 | Docker Compose | Kubernetes manifests | Compose matches the stage where most systems start. Kubernetes appears in the guide and in v1 as a gateway example. |

## 7. Deliberately omitted

Each topic below was considered and left out, with the reason.

1. **Network-layer DDoS (L3 and L4).** It is handled by the CDN or cloud
   provider. No application design changes it.
2. **Bot detection, CAPTCHA and fingerprinting.** These decide how far a
   caller's identity can be trusted, which is a separate problem. S1 and S4
   note where they would plug in.
3. **Billing, invoicing and metering vendors.** The S3 ledger records used and
   limit, and a billing system reads from it.
4. **Exact global limits across regions.** Rejected, not deferred: every
   request would wait on a cross-region round trip. v1 covers per-region
   budgets with a stated overshoot.
5. **Load shedding based on server health.** Deferred to v1. It protects the
   server whoever the caller is, and it needs its own signals (queue depth,
   latency), so it is kept apart from caller limits.
6. **Vendor configuration library.** Gateway and CDN configuration formats
   change faster than this repository would be updated. v1 has one worked
   Envoy Gateway example; otherwise blueprints name the layer and the
   setting, and link to the vendor's documentation.
7. **Authentication.** Assumed to exist. The reference implementation uses
   static API keys from a seeded table.
8. **Client SDK retry behavior.** Covered as guidance in S7 (backoff with
   jitter, honoring `Retry-After`), without client code.
9. **Other languages.** Python for the reference, JavaScript only for the
   visualizer, Lua only inside Redis.
