# Coverage map for rate limiting and quota design

This file lists every rate limiting and quota situation the kit knows about and
says how far the kit covers each one. Read it before designing or auditing, so
that a situation the kit does not cover is recognized instead of guessed at.

Each entry has one of three statuses:

- **Built.** A path step with a step file, named must-haves, running
  reference code, a measured result and a visual scene.
- **Listed.** Not built. The entry says when the situation applies, what it
  changes in the design, and which built parts still apply to it. A blueprint
  for a listed situation must say that the kit does not cover it and quote the
  entry.
- **Out of scope.** A different problem. The entry says whose problem it is.

A listed entry is a deliberate decision not to build, recorded so that it can
be revisited. It is not a complete design.

## 1. Built: the path

The five steps follow the order in which most systems meet the problem. Each
step keeps the must-haves of the steps before it.

| Step | Situation | What the step settles |
|---|---|---|
| `ip-limit-at-the-edge` | One API, anonymous or mixed traffic, floods and bursts | The edge rejects by IP before the app runs. Why the app should not do this work. Shared IPs (office NAT, mobile carriers), IPv6, forwarded headers, direct access to the origin. |
| `identity-limit-one-server` | Callers have API keys or accounts. One server, several workers or threads. | The key comes from a verified identity. Counting is atomic and shared by every worker. Plan tiers and weighted cost. |
| `distributed-limit` | Several instances, or several APIs that share limits | The store is a network dependency: one clock, timeouts, behavior when the store is down, eviction, several limits on one request. |
| `quota-ledger` | An allowance per billing period that customers pay for | Rate limit and quota as two systems. A durable ledger. Hard and soft quotas and how each changes the design. |
| `llm-token-budget` | Requests whose cost is known only after the response | Charging after the fact, the bound on overshoot, streamed responses that end early. Token rate plus token quota. A limit on requests in flight per caller. |

Checks that apply to every step (rollout in log-only mode, choosing the
numbers, response format, metrics, exemptions) are in `common-checks.md`.

## 2. Listed: other things that get limited

Entries are ordered by how often they come up. The first three are the next
candidates to build.

### `login-otp-reset`
- **When:** an endpoint checks or sends a credential (login, one-time code,
  password reset).
- **Changes:** three keys (account, IP, and the account and IP pair). Failed
  and rejected attempts both count. Accounts are not locked, because a lockout
  lets anyone who knows a username block that user; devices that logged in
  successfully before are exempt from the per-account limit. A rejection has a
  growing `Retry-After`; the server never sleeps. Sending a code is limited
  per phone number or email address, because each message costs money.
  Verifying a code is limited per code. Responses are identical for known and
  unknown accounts. One password tried across many accounts from many IPs
  passes every per-key limit and needs an alert on the total failed-login
  rate. When the store is down, use the local fallback, not fail closed.
- **Reuse:** `ip-limit-at-the-edge` client IP rules, `distributed-limit` store rules, the common checks.

### `expensive-endpoints`
- **When:** a route does heavy work per request (exports, reports, large
  searches).
- **Changes:** a limit on requests in flight per caller comes first, because
  10 requests per minute still allows 10 running at once. Slots are leases
  that expire and are renewed while a long job runs. Cost is weighted per
  route. Moving the work to a queue is often the better design.
- **Reuse:** `identity-limit-one-server` weighted cost, `distributed-limit` store rules, the
  `llm-token-budget` concurrency limit (leased slots per caller).

### `outbound-third-party`
- **When:** our code calls a provider that enforces its own limit.
- **Changes:** this is shaping, not rejection. A call over the limit waits in
  a queue and is dropped only when the wait would pass the caller's deadline.
  One bucket per provider account is shared by every instance and set below
  the provider's limit. A 429 or `Retry-After` from the provider overrides
  the local bucket, and the bucket lowers its rate, because other systems may
  use the same provider account. Interactive calls and background jobs get
  separate shares. Retries back off with jitter. GCRA or a leaky bucket queue
  fits better than a token bucket.
- **Reuse:** `distributed-limit` store rules.

### `org-and-user-hierarchy`
- **When:** an organization has many users or keys and both levels have
  limits.
- **Changes:** two limits per request, checked in one atomic step so a
  rejection by one does not consume from the other. One user can use the whole
  organization's limit unless users have a share.
- **Reuse:** `distributed-limit` rule for several limits on one request.

### `costly-actions`
- **When:** a request sends email or SMS, creates an account, or creates a
  billable resource.
- **Changes:** limits are per actor and per target (the recipient), usually
  per day. Signup is limited per IP and per email domain.
- **Reuse:** `ip-limit-at-the-edge` client IP rules, `quota-ledger` for daily allowances.

### `per-resource-hot-target`
- **When:** many callers request one resource at once (a celebrity's profile,
  a viral item).
- **Changes:** every caller is inside its own limit, so per-caller limits do
  nothing. The fix is caching, a limit per resource, or load shedding.
- **Reuse:** none of the per-caller steps. See `load-shedding`.

### `load-shedding`
- **When:** the server is unhealthy whoever the callers are.
- **Changes:** the signals are queue depth, latency and requests in flight,
  not per-caller counts. Requests are shed by priority and get 503, not 429.
  It is a separate component from caller limits.
- **Reuse:** the common checks on response format and metrics.

### `websockets-and-streams`
- **When:** connections stay open (WebSocket, server-sent events).
- **Changes:** a per-request limit sees one request. Needed instead: a limit
  on open connections per caller, on messages per connection, and on
  connection attempts.
- **Reuse:** `identity-limit-one-server` identity rules.

### `batch-and-graphql`
- **When:** one HTTP request carries many operations.
- **Changes:** cost is the number of operations or the query's computed
  complexity, known before execution. Batch size has a cap.
- **Reuse:** `identity-limit-one-server` weighted cost.

### `uploads-and-bandwidth`
- **When:** the scarce thing is bytes, not requests.
- **Changes:** body size is capped at the edge and rejected before the body is
  read. Allowances are in bytes per period.
- **Reuse:** `quota-ledger` for byte allowances.

### `inbound-webhooks`
- **When:** a provider calls our endpoint.
- **Changes:** a 429 makes the provider retry and may disable the webhook.
  Verify the signature, accept, enqueue, and process at our own rate.
- **Reuse:** none.

### `scraping-and-enumeration`
- **When:** a caller stays under the rate limit and still walks the whole
  dataset.
- **Changes:** rate limits do not stop slow scraping. Daily caps on distinct
  records and on pagination depth help; the rest is bot detection.
- **Reuse:** `quota-ledger` for daily caps.

### `global-spend-cap`
- **When:** an upstream cost (LLM, SMS) must stay under one total budget.
- **Changes:** per-caller limits can add up to more than the budget. One
  global counter, an alert, and a switch that stops the spending.
- **Reuse:** `llm-token-budget` settlement, `quota-ledger` ledger.

### `internal-service-calls`
- **When:** services call each other.
- **Changes:** the key is the calling service. The original caller's identity
  is passed along so its limit applies once, at the entry. Retries between
  services need a retry budget, or one failure multiplies load.
- **Reuse:** `distributed-limit`.

### `background-jobs`
- **When:** tenants enqueue work that shared workers process.
- **Changes:** the limit is on enqueue rate and on worker concurrency per
  tenant, so one tenant's backlog does not delay the others.
- **Reuse:** `expensive-endpoints`.

## 3. Listed: identity

### `distributed-sources`
- **When:** an attacker has many IPs (botnet, residential proxies).
- **Changes:** each IP stays under the `ip-limit-at-the-edge` limit. An IP limit only stops a
  single noisy source; the rest needs the edge's bot and WAF rules.
- **Reuse:** `ip-limit-at-the-edge` as the first layer only.

### `multi-account-evasion`
- **When:** free-tier callers create many accounts to multiply an allowance.
- **Changes:** a limiter cannot solve this. Limit signup (see
  `costly-actions`) and tie the allowance to something verified, such as a
  payment method or phone number.
- **Reuse:** `quota-ledger` ledger, keyed by the verified thing.

### `leaked-or-shared-keys`
- **When:** one API key is used from many places.
- **Changes:** the per-key limit bounds the damage. Add an alert on distinct
  IPs per key, and key rotation.
- **Reuse:** `identity-limit-one-server`.

### `ip-address-privacy`
- **When:** IP addresses are personal data under the law that applies.
- **Changes:** short expiry on IP keys, no raw IPs in long-lived logs or
  metric labels.
- **Reuse:** `ip-limit-at-the-edge`.

## 4. Listed: runtime and topology

### `serverless-functions`
- **When:** the API runs on Vercel functions, AWS Lambda, or an edge runtime
  such as Next.js middleware.
- **Changes:** there is no long-lived process. In-memory state is lost and
  every concurrent instance has its own copy, so a shared store is required
  from the first request. Opening a connection per invocation can exhaust
  Redis, so use a Redis reached over HTTP or a connection pooler, and budget
  the added latency per check. The local fallback for a store outage does not
  exist. Use the platform's firewall or edge middleware for `ip-limit-at-the-edge`. The
  platform's own concurrency cap is also a limit and should be set
  deliberately.
- **Reuse:** all of `distributed-limit` except the local fallback; `quota-ledger` and `llm-token-budget` unchanged.

### `kubernetes`
- **When:** the API runs as pods behind a gateway.
- **Changes:** nothing in the algorithms. Autoscaling changes the pod count,
  so any limit kept per pod grows with it (the `identity-limit-one-server` trap at a larger size).
  Autoscaling does not replace a limiter: it adds capacity for an abusive
  caller instead of blocking it. A Gateway API implementation can carry `ip-limit-at-the-edge`
  and per-route caps; ingress-nginx was retired in March 2026. Health probes
  are exempt.
- **Reuse:** `ip-limit-at-the-edge`, `identity-limit-one-server` and `distributed-limit` unchanged.

### `shared-rate-limit-service`
- **When:** many services need one policy.
- **Changes:** the limiter becomes its own service that the gateway calls
  (the Envoy rate limit service pattern). It adds a network hop and a new
  dependency for every request.
- **Reuse:** `distributed-limit` store rules inside that service.

### `multi-region`
- **When:** the API serves from more than one region.
- **Changes:** an exact global limit needs a cross-region round trip on every
  request, which is not acceptable. Either each region gets a share of the
  limit, or regions count locally and sync asynchronously with a stated
  overshoot. The quota ledger has one home region, or allowances are split
  per region.
- **Reuse:** `distributed-limit` within each region.

### `redis-cluster`
- **When:** one Redis is no longer enough.
- **Changes:** keys are sharded. A script that touches several keys needs
  them in one slot (a hash tag), and a hash tag on the tenant puts all of a
  large tenant's keys on one shard.
- **Reuse:** `distributed-limit`.

### `other-language-stacks`
- **When:** the target app is not Python.
- **Changes:** the must-haves, the Lua script and the test vectors apply
  unchanged. The kit does not vet limiter libraries for other languages.
- **Reuse:** everything except the Python reference code.

## 5. Listed: scale

How the number of callers changes the design:

| Active callers | Peak requests | Design that holds |
|---|---|---|
| Tens to hundreds | Tens per second | `identity-limit-one-server`: one server, one local Redis |
| Thousands | Hundreds to low thousands per second | `distributed-limit`: one Redis with a replica |
| Hundreds of thousands and up | Tens of thousands per second and up | `distributed-limit` plus `many-keys`, `high-request-rate`, `hot-key` |

### `many-keys`
- **When:** active callers number in the hundreds of thousands or more.
- **Changes:** memory is active keys times bytes per key, so measure the bytes
  per key. Expiry bounds it. State is created only after identity is
  verified, so an attacker cannot create keys. The sliding window log is
  ruled out.
- **Reuse:** `distributed-limit`.

### `high-request-rate`
- **When:** limiter calls approach what one Redis can serve.
- **Changes:** measure first. Then local token leases (see `hot-key`), then
  `redis-cluster`.
- **Reuse:** `distributed-limit`.

### `hot-key`
- **When:** one caller is a large share of all traffic (a celebrity
  customer).
- **Changes:** one key lives on one shard and cannot be spread. Each instance
  leases a batch of tokens and spends it locally, which overshoots by at most
  instances times batch size. For quotas the same caller is one hot ledger
  row: lease chunks of the allowance from the ledger. A caller of this size usually
  gets its own negotiated limits.
- **Reuse:** `distributed-limit`, `quota-ledger`.

### `noisy-tenant-fairness`
- **When:** the limits of all callers add up to more than the system's
  capacity.
- **Changes:** a large caller inside its limit can still starve the rest. A
  capacity-based global limit with fair shares is needed on top of per-caller
  limits.
- **Reuse:** `distributed-limit`; see `load-shedding`.

### `synchronized-retries`
- **When:** many clients are rejected together and retry together.
- **Changes:** add jitter to `Retry-After`, prefer a token bucket to a fixed
  window (a window reset releases everyone at once), and have clients back
  off.
- **Reuse:** the common check on response format.

## 6. Listed: operations

### `limit-overrides`
- **When:** sales or support change limits per customer.
- **Changes:** overrides live in a database table with an expiry and an
  owner. The plan cache's lifetime is the delay before a change applies.
- **Reuse:** `identity-limit-one-server` plan lookup.

### `algorithm-migration`
- **When:** the algorithm or the script changes its stored state.
- **Changes:** put a version in the key prefix. Old keys expire; counts reset
  once at the switch.
- **Reuse:** `distributed-limit`.

### `customer-visibility`
- **When:** customers ask how much they have used.
- **Changes:** a usage endpoint or dashboard that reads the ledger, and
  published documentation of the limits. The built steps provide headers and
  the 429 body only.
- **Reuse:** `quota-ledger` ledger.

### `support-tooling`
- **When:** someone asks why a request was limited.
- **Changes:** log each rejection with key, limit, route and request ID, and
  give support a way to look up and reset one key.
- **Reuse:** the common check on metrics and logs.

### `quota-periods-and-credits`
- **When:** quotas need more than a calendar month.
- **Changes:** periods anchored to the signup date, proration on plan change,
  unused allowance carried over, one-off grants and top-ups, prepaid credit
  balances that never reset, a job that reconciles the counter with the usage
  events, and delivery of threshold notifications.
- **Reuse:** `quota-ledger` ledger tables.

### `reservation-for-unknown-cost`
- **When:** the `llm-token-budget` step's overshoot bound is too loose, for example one request can
  cost a large share of the allowance.
- **Changes:** reserve an estimate before the call and settle after. Needs
  reservation rows with an expiry and a cleanup job, and over-reserving
  blocks callers who would have fit.
- **Reuse:** `llm-token-budget`.

### `tests-in-the-target-app`
- **When:** the target app's test suite runs against the limiter.
- **Changes:** pass time in, never sleep. Tests that are not about limits run
  with limits raised.
- **Reuse:** the vector format.

### `client-retry-behavior`
- **When:** we also write the client or SDK.
- **Changes:** honor `Retry-After`, back off with jitter, cap retries.
- **Reuse:** none.

## 7. Listed: algorithms

Built: token bucket (`identity-limit-one-server`, `distributed-limit`), token bucket with debt and concurrency limit with leased slots (`llm-token-budget`), fixed window and
sliding window counter (the `ip-limit-at-the-edge` step's visual scene; these are what edge products use),
and the ledger counter (`quota-ledger`).

| Algorithm | When it fits | Why it is not built |
|---|---|---|
| `sliding-window-log` | Exact counts at low volume | Stores every timestamp; ruled out by `many-keys` |
| `leaky-bucket-queue` | Shaping, where requests wait | Belongs to `outbound-third-party` |
| `gcra` | Token bucket behavior with one stored value; can schedule a wait | Same decisions as token bucket; saves memory only at `many-keys` scale |
| `adaptive-limits` | Limits that follow measured capacity | Belongs to `load-shedding` and `outbound-third-party` |

## 8. Out of scope

| Topic | Whose problem it is |
|---|---|
| Network-layer DDoS (L3 and L4) | The CDN or cloud provider |
| Bot detection, CAPTCHA, device fingerprinting | A bot management product; `ip-limit-at-the-edge` and `login-otp-reset` say where it connects |
| Invoicing and payment | A billing system that reads the `quota-ledger` ledger |
| An exact global limit across regions | Rejected: see `multi-region` |
| Authentication | Assumed to exist; the kit starts from a verified identity |
