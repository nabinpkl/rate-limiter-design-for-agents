# Coverage map for rate limiting and quota design

This file lists every rate limiting and quota situation the kit knows about and
says how far the kit covers each one. Read it before designing or auditing, so
that a situation the kit does not cover is recognized instead of guessed at.

Each entry has one of three statuses:

- **Built.** A path step with a step file, named must-haves, running
  reference code, a measured result and a visual scene.
- **Listed.** Not built. The entry says when the situation applies, what it
  changes in the design, and which built parts still apply to it. Where a
  claim rests on outside evidence, a Sources line gives the primary source
  with its date. A blueprint
  for a listed situation must say that the kit does not cover it and quote the
  entry.
- **Out of scope.** A different problem. The entry says whose problem it is.

A listed entry is a deliberate decision not to build, recorded so that it can
be revisited. It is not a complete design.

## 1. The path

The five steps follow the order in which most systems meet the problem. Each
step keeps the must-haves of the steps before it. Only a step with a step file
is built; the others are designed in this kit's repository and listed here so a
design can name them, but their guidance is not yet in this folder.

| Step | Status | Situation | What the step settles |
|---|---|---|---|
| [`ip-limit-at-the-edge`](steps/1-ip-limit-at-the-edge.md) | Built | One API, anonymous or mixed traffic, floods and bursts | The edge rejects by IP before the app runs. Why the app should not do this work. Shared IPs (office NAT, mobile carriers), IPv6, forwarded headers, direct access to the origin. |
| `identity-limit-one-server` | Not yet built | Callers have API keys or accounts. One server, several workers or threads. | The key comes from a verified identity. Counting is atomic and shared by every worker. Plan tiers and weighted cost. |
| `distributed-limit` | Not yet built | Several instances, or several APIs that share limits | The store is a network dependency: one clock, timeouts, behavior when the store is down, eviction, several limits on one request. |
| `quota-ledger` | Not yet built | An allowance per billing period that customers pay for | Rate limit and quota as two systems. A durable ledger. Hard and soft quotas and how each changes the design. |
| `llm-token-budget` | Not yet built | Requests whose cost is known only after the response | Charging after the fact, the bound on overshoot, streamed responses that end early. Token rate plus token quota. A limit on requests in flight per caller. |

Checks that apply to every step are in [common-checks.md](common-checks.md), and
the failure class of every check is defined in [failure-classes.md](failure-classes.md).

## 2. Listed: other things that get limited

Entries are ordered by how often they come up. The first three are the next
candidates to build.

### `login-otp-reset`
- **When:** an endpoint checks or sends a credential (login, one-time code,
  password reset).
- **Changes:** three keys (account, IP, and the account and IP pair). Failed
  and rejected attempts both count. The first defense is a wait that grows
  per account, per IP and per pair, so an attacker who knows a username slows
  that user but cannot lock them out; devices that logged in successfully
  before are exempt from the per-account limit. Where NIST SP 800-63B
  applies, consecutive failures on one authenticator are also capped at 100
  or fewer, after which the authenticator is disabled and the user recovers
  through a separate path; NIST lists growing waits, bot challenges and risk
  signals as ways to keep an attacker from reaching that cap. A rejection has
  a growing `Retry-After`; the server never sleeps. Sending a code is limited
  per phone number or email address, because each message costs money.
  Verifying a code is limited per code. Responses are identical for known and
  unknown accounts. One password tried across many accounts from many IPs
  passes every per-key limit and needs an alert on the total failed-login
  rate. When the store is down, use the local fallback, not fail closed.
- **Reuse:** `ip-limit-at-the-edge` client IP rules, `distributed-limit` store rules, the common checks.
- **Sources:** [NIST SP 800-63B revision 4, page rendered 2025-08-26](https://pages.nist.gov/800-63-4/sp800-63b.html).

### `expensive-endpoints`
- **When:** a route does heavy work per request (exports, reports, large
  searches).
- **Changes:** a limit on requests in flight per caller comes first, because
  10 requests per minute still allows 10 running at once. Slots are leases
  that expire and are renewed while a long job runs. Cost is weighted per
  route. Moving the work to a queue is often the better design.
- **Reuse:** `identity-limit-one-server` weighted cost, `distributed-limit` store rules, the
  `llm-token-budget` concurrency limit (leased slots per caller). In-process
  concurrency limiters (for example .NET's `ConcurrencyLimiter`) count per
  instance only.
- **Sources:** [.NET ConcurrencyLimiter.cs at v10.0.15, 2026-10-20](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/ConcurrencyLimiter.cs#L229-L290).

### `outbound-third-party`
- **When:** our code calls a provider that enforces its own limit.
- **Changes:** this is shaping, not rejection. A call over the limit waits in
  a queue and is dropped only when the wait would pass the caller's deadline.
  One bucket per provider account is shared by every instance and set below
  the provider's limit. A 429 or `Retry-After` from the provider overrides
  the local bucket, and the bucket lowers its rate, because other systems may
  use the same provider account. Interactive calls and background jobs get
  separate shares. Retries back off with jitter. GCRA or a leaky bucket queue
  fits better than a token bucket. A provider SDK's own retries are turned
  off or counted in the bucket, or each call is retried at two layers. A
  cached "over the limit" verdict is keyed by the provider's own scope (the
  credential or installation) and expires at that limit's reset
  (`local-block-cache-expires`); a verdict cached past its reset or under a
  wider key blocks callers who are not limited. Waiting is right here and
  only here: the queue has a bound and each call a deadline (the inbound side
  rejects instead; see the common check `inbound-limit-rejects-not-waits`). Assume the provider counts
  rejected and failed calls against the limit unless its docs say otherwise,
  and model its own token counting rule, which may differ from the bill.
- **Reuse:** `distributed-limit` store rules.
- **Sources:** [GitHub availability report, April 2026, published 2026-05-14](https://github.blog/news-insights/company-news/github-availability-report-april-2026); [AWS Builders' Library, timeouts, retries and backoff with jitter, 2019-12-05](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter); [Anthropic docs, rate limits, no date verifiable](https://platform.claude.com/docs/en/api/rate-limits); [OpenAI docs, rate limits, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits); [Discord docs, rate limits, no date verifiable](https://docs.discord.com/developers/topics/rate-limits); [@upstash/ratelimit cache.ts at v2.2.1, 2026-11-12](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/cache.ts#L1-L55); [envoyproxy/ratelimit base_limiter.go at 3dfe2f9, 2026-11-13](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/base_limiter.go#L94-L100).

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
  It is a separate component from caller limits. An emergency throttle is
  raised again in steps, each held until latency and error rate are stable;
  lifting it at once brings back the load that caused it. A rate limiter that
  makes inbound requests wait instead of rejecting them is load added, not
  shed: check the queue or timeout setting of JVM, .NET and Node limiters.
- **Reuse:** the common checks on response format and metrics.
- **Sources:** [Google SRE book, Handling Overload, 2017](https://sre.google/sre-book/handling-overload/); [Google SRE book, Addressing Cascading Failures, 2017](https://sre.google/sre-book/addressing-cascading-failures/); [Slack Engineering, incident of 2022-02-22, published 2022-04-26](https://slack.engineering/slacks-incident-on-2-22-22/); [Resilience4j RateLimiterConfig.java at v2.4.0, 2026-03-14](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/RateLimiterConfig.java#L152-L156); [Guava RateLimiter.java at v33.8.0, 2026-11-02](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/RateLimiter.java#L411-L428).

### `websockets-and-streams`
- **When:** connections stay open (WebSocket, server-sent events).
- **Changes:** a per-request limit sees one request. Needed instead: a limit
  on open connections per caller, on messages per connection, and on
  connection attempts.
- **Reuse:** `identity-limit-one-server` identity rules.

### `batch-and-graphql`
- **When:** one HTTP request carries many operations.
- **Changes:** cost is the number of operations or the query's computed
  complexity, known before execution from its worst case. Batch size and the
  cost of one request have caps, and requests in flight per caller are
  limited as well. Shopify charges the worst case up front and refunds the
  difference after execution, which is the `reservation-for-unknown-cost`
  pattern.
- **Reuse:** `identity-limit-one-server` weighted cost.
- **Sources:** [GitHub docs, GraphQL rate and query limits, no date verifiable](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api); [Shopify docs, GraphQL Admin API rate limits, no date verifiable](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits).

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
  services need a retry budget and happen at one layer only, or one failure
  multiplies load at every hop.
- **Reuse:** `distributed-limit`.
- **Sources:** [AWS Builders' Library, timeouts, retries and backoff with jitter, 2019-12-05](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter); [Google SRE book, Handling Overload, 2017](https://sre.google/sre-book/handling-overload/).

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
  deliberately, because it also bounds the number of store connections. The
  store client is created outside the request handler so warm instances
  reuse it.
- **Reuse:** all of `distributed-limit` except the local fallback; `quota-ledger` and `llm-token-budget` unchanged.
- **Sources:** [AWS docs, Lambda concurrency, no date verifiable](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html); [AWS docs, ElastiCache troubleshooting, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html); [Upstash docs, ratelimit features, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features); [@upstash/ratelimit ratelimit.ts at v2.2.1, 2026-11-12](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/ratelimit.ts#L129).

### `kubernetes`
- **When:** the API runs as pods behind a gateway.
- **Changes:** nothing in the algorithms. Autoscaling changes the pod count,
  so any limit kept per pod grows with it (the `identity-limit-one-server` trap at a larger size).
  Most libraries and proxies keep counts in process memory by default, so an
  audit checks where the state lives, not only that a limiter is
  configured.
  Autoscaling does not replace a limiter: it adds capacity for an abusive
  caller instead of blocking it. A Gateway API implementation can carry `ip-limit-at-the-edge`
  and per-route caps; ingress-nginx was retired in March 2026. Health probes
  are exempt.
- **Reuse:** `ip-limit-at-the-edge`, `identity-limit-one-server` and `distributed-limit` unchanged.
- **Sources:** [Kubernetes docs, Horizontal Pod Autoscaling, no date verifiable](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/); [Kubernetes blog, ingress-nginx retirement, 2025-11-11](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/); [express-rate-limit stores.mdx at v8.7.4, 2026-11-09](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/docs/reference/stores.mdx#L6-L24); [Envoy local_rate_limit.proto at v1.40.2, 2026-10-27](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/local_ratelimit/v3/local_rate_limit.proto#L105-L130).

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
  per region. A design that counts locally and syncs later states its
  overshoot as a number (instances times the share not yet synced). A sync
  that overwrites counts instead of adding them is not a shared limit at
  all. HAProxy peer replication suits failover of one active node, not
  several active nodes counting together.
- **Reuse:** `distributed-limit` within each region.
- **Sources:** [Envoy docs, global rate limiting, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting); [Cloudflare docs, request rate calculation, 2026-04-16](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/); [Upstash docs, ratelimit features, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features); [HAProxy configuration.txt at v3.5-dev12, 2026-11-12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/doc/configuration.txt#L33420-L33435); [Kong rate-limiting policies at 3.9.4, 2026-10-12](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua#L177-L205); [@upstash/ratelimit multi.ts at v2.2.1, 2026-11-12](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/multi.ts#L230-L328).

### `redis-cluster`
- **When:** one Redis is no longer enough.
- **Changes:** keys are sharded. A script that touches several keys needs
  them in one slot (a hash tag), and a hash tag on the tenant puts all of a
  large tenant's keys on one shard. Every key a script touches is passed in
  `KEYS`. A failover can lose acknowledged writes,
  which a rate limit accepts and a quota does not.
- **Reuse:** `distributed-limit`.
- **Sources:** [Redis docs, cluster specification, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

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
  ruled out. An edge limiter forgets keys too when its memory is full (nginx
  evicts the least recently used state from a full zone), so edge zones are
  sized for the active key count. Every in-process or edge map of keys has a
  bound, and the design says what happens at it: evicting a key resets that
  caller, and refusing a new key either rejects or admits it. A limit whose
  key the caller controls (an IP, an unverified header) is sized for an
  attacker who sends a new key with every request.
- **Reuse:** `distributed-limit`.
- **Sources:** [Redis docs, key eviction, no date verifiable](https://redis.io/docs/latest/develop/reference/eviction/); [nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html); [Envoy local_rate_limit.proto at v1.40.2, 2026-10-27](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/local_ratelimit/v3/local_rate_limit.proto#L184-L192); [Traefik ttlmap.go at v3.7.19, 2026-11-13](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/ttlmap/ttlmap.go#L98-L99).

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
  gets its own negotiated limits. Measure per-key load before sharding.
- **Reuse:** `distributed-limit`, `quota-ledger`.
- **Sources:** [Redis docs, cluster specification, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/); [AWS docs, ElastiCache troubleshooting, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html).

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
  window (a window reset releases everyone at once; windows aligned to the
  epoch reset every caller at the same instant), and have clients back
  off. Restarts and reconnects after an outage are jittered too: several
  public outages were prolonged by clients and tasks retrying in step once
  the first fault was fixed.
- **Reuse:** the common check on response format.
- **Sources:** [Google Cloud incident report, 2025-06-13](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW); [AWS service event summary, 2021-12-10](https://aws.amazon.com/message/12721/); [AWS Architecture Blog, exponential backoff and jitter, 2015-03-04](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/); [Google SRE book, Addressing Cascading Failures, 2017](https://sre.google/sre-book/addressing-cascading-failures/); [envoyproxy/ratelimit cache_key.go at 3dfe2f9, 2026-11-13](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/cache_key.go#L94-L102).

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
  blocks callers who would have fit. Shopify's GraphQL Admin API works this
  way: it charges a query's worst-case cost and refunds the difference.
- **Reuse:** `llm-token-budget`.
- **Sources:** [Shopify docs, GraphQL Admin API rate limits, no date verifiable](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits).

### `tests-in-the-target-app`
- **When:** the target app's test suite runs against the limiter.
- **Changes:** pass time in, never sleep. Tests that are not about limits run
  with limits raised. The Lua script is tested against the Redis the target
  deploys (version and flavor, such as Valkey or a hosted Redis), because
  scripts that pass on one flavor have failed on another.
- **Reuse:** the vector format.
- **Sources:** [upstash/ratelimit-js issue #162, 2026-09-29](https://github.com/upstash/ratelimit-js/issues/162); [limits redis.py at 5.8.0, 2026-02-05](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/redis.py#L146-L168).

### `client-retry-behavior`
- **When:** we also write the client or SDK.
- **Changes:** honor `Retry-After`, back off with capped exponential delay
  and full jitter, cap retries, and keep a retry budget so retries cannot
  multiply load during an outage.
- **Reuse:** none.
- **Sources:** [AWS Architecture Blog, exponential backoff and jitter, 2015-03-04](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/); [AWS Builders' Library, timeouts, retries and backoff with jitter, 2019-12-05](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter); [RFC 9110, 2022-06](https://www.rfc-editor.org/rfc/rfc9110).

## 7. Listed: algorithms

Built: token bucket (`identity-limit-one-server`, `distributed-limit`), token bucket with debt and concurrency limit with leased slots (`llm-token-budget`), fixed window and
sliding window counter (the `ip-limit-at-the-edge` step's visual scene; Cloudflare and Kong use window counters, while nginx `limit_req` is a leaky bucket and AWS API Gateway a token bucket),
and the ledger counter (`quota-ledger`). [algorithms.md](algorithms.md) compares how each decides, with nginx's leaky bucket.

| Algorithm | When it fits | Why it is not built |
|---|---|---|
| `sliding-window-log` | Exact counts at low volume | Stores every timestamp; ruled out by `many-keys`. Explained and simulated in [algorithms.md](algorithms.md), not in the reference |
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
