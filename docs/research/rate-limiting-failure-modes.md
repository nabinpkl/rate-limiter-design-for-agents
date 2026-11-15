# Rate limiting and quota failure modes

Research date: 2026-11-15.

This file collects the ways rate limiters and quotas fail in production: how
they cause outages, how they fail to prevent them, and how they are bypassed.
Every finding cites a primary source: an official doc, a specification, source
code, or the company's own engineering blog or postmortem. Each source carries
its published or last-updated date, or the words "no date verifiable".

How to use it: each section names one failure mode, explains the mechanism,
lists the evidence, states the default the kit should take, and names the kit
slug it belongs to (a path step, a must-have written as
`<step-slug>/<must-have-slug>`, a coverage map entry, or a common check). A
proposed slug that the kit does not have yet is written as "new:
<proposed-slug>". Findings that disagree with SPEC.md or the coverage map are
gathered in "Contradictions with the SPEC" near the end. Pages read on
2026-11-15 that show no date may change without notice; check them again
before quoting a number in a step file.

## A limit change that rejects every request

**What happens.** A change to limiter configuration or limiter code is pushed
widely and turns the limiter against all traffic. The limiter is on the path
of every request, so a bad rule fails the whole service at once, not one
caller.

**Evidence.**
- GitHub's availability report for September 2025 describes a feature flag
  partly deployed to a global rate limiter for Copilot. An edge case put the
  configuration in an invalid state, and the limiter "unintentionally limited
  100% of requests", returning 403 errors for about 25 minutes until the flag
  was reverted. Follow-ups were anomaly monitors and more rate limit scaling
  tests before production.
  ([GitHub, 2025-10-08](https://github.blog/news-insights/company-news/github-availability-report-september-2025/))
- GitHub's report for April 2026 describes a bug that "incorrectly applied a
  rate limit globally across all users" of the Copilot coding agent instead of
  the one installation that triggered it. Error rates averaged 83.9 percent of
  requests across four outage waves, and about 22,700 workflow creations were
  delayed or failed.
  ([GitHub, 2026-05-14](https://github.blog/news-insights/company-news/github-availability-report-april-2026))
- Cloudflare's postmortem of 2024-06-20: a new DDoS rule keyed on cookies
  "exposed a latent bug in our existing rate-limiting component". A
  self-referential call in the key generator spun one process at full CPU per
  poisoned request, and load balancing spread the poison to other data
  centers. At peak, 1.4 to 2.1 percent of CDN requests got an error page; the
  incident lasted 114 minutes.
  ([Cloudflare, 2024-06-26](https://blog.cloudflare.com/cloudflare-incident-on-june-20-2024))
- Google Cloud's report of 2025-06-12: a quota policy with blank fields
  replicated globally within seconds and crashed Service Control, the binary
  that checks authorization, policy and quota for every API request. API
  requests failed with 503. Remediations include feature flags off by default
  for critical binaries and incremental propagation of globally replicated
  policy data.
  ([Google Cloud, 2025-06-13](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW))
- Stripe recommends putting each limiter behind a feature flag as a kill
  switch and running it first in a mode that only observes.
  ([Stripe, 2017-03-30, may be stale](https://stripe.com/blog/rate-limiters))

**Prior for the kit.** Treat a change to limits, keys or limiter code as a
deploy: staged by percentage, validated before it propagates, observed in
log-only mode, and behind a kill switch that disables enforcement without a
deploy. An invalid configuration falls back to the last valid one.

**Maps to.** `log-only-rollout`, `limits-in-config`; new:
`limit-change-staged`.

## The limiter or quota check as a single point of failure

**What happens.** When the limiter, its store, or a quota service is down or
slow, every request that waits on it fails or slows. Failing closed turns a
limiter outage into a full outage; failing open removes protection exactly
when the system is stressed.

**Evidence.**
- Google Cloud's Service Control incident (above) failed closed: crashing
  quota checks made API requests return 503 across regions. Google's first
  remediation is to modularize Service Control so that failing checks fail
  open and requests are still served.
  ([Google Cloud, 2025-06-13](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW))
- Stripe's guidance is that "any coding or operational errors would fail
  open", with exceptions caught at every level.
  ([Stripe, 2017-03-30, may be stale](https://stripe.com/blog/rate-limiters))
- Envoy's rate limit filter has a 20 millisecond default timeout for the call
  to the rate limit service. With `failure_mode_deny` set to true it "will not
  allow traffic in case of communication failure" and returns
  `status_on_error`, default 500. The field is a protobuf boolean, so the
  unset default is false (allow); the page does not state the default in
  words.
  ([Envoy docs, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/api-v3/extensions/filters/http/ratelimit/v3/rate_limit.proto))
- Upstash's rate limit SDK allows the request when the limit check exceeds its
  timeout, default 5 seconds, and records the reason on the result.
  ([Upstash docs, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features))

**Prior for the kit.** Keep the three outage behaviors chosen per route and
counted in a metric. Apply them to the limiter's own exceptions and crashes,
not only to store timeouts, so a bug in limiter code takes the same path as a
store outage.

**Maps to.** `distributed-limit/outage-behavior-per-route`,
`distributed-limit/store-timeout`, `distributed-limit/outage-counted`.

## Synchronized retries after a failure

**What happens.** Many clients fail at the same moment and retry on the same
schedule. The retries arrive as waves that keep the recovering system
overloaded. Fixed backoff, missing jitter, and fixed reset times all line
clients up.

**Evidence.**
- Google Cloud: as Service Control tasks restarted in the large us-central1
  region, they overloaded the Spanner table they read from, because they
  lacked "randomized exponential backoff". Recovery in that region took up to
  about 2 hours 40 minutes, against about 40 minutes elsewhere. Engineers
  throttled task creation and rerouted traffic.
  ([Google Cloud, 2025-06-13](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW))
- AWS's summary of the 2021-12-07 us-east-1 event: an automated scaling
  activity triggered a surge of connections from internal clients that
  overwhelmed networking devices, and congestion caused retries, "resulting in
  even more connection attempts and retries". A latent bug stopped clients from
  backing off as designed.
  ([AWS, 2021-12-10](https://aws.amazon.com/message/12721/))
- Cloudflare's dashboard and API outage of 2025-09-12: a React effect that
  re-ran on every render called the Tenant Service API many times, and failed
  calls were retried. When the service recovered, every dashboard
  re-authenticated at once, which the post calls a thundering herd. Fixes
  include random delays on dashboard retries and marking retried requests.
  ([Cloudflare, 2025-09-13](https://blog.cloudflare.com/deep-dive-into-cloudflares-sept-12-dashboard-and-api-outage/))
- AWS's simulation of backoff found that exponential backoff without jitter
  still clusters calls; full jitter used the least work. "The return on
  implementation complexity of using jittered backoff is huge."
  ([AWS Architecture Blog, Marc Brooker, 2015-03-04, old but still the cited reference](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/))
- The Google SRE book: "Always use randomized exponential backoff when
  scheduling retries."
  ([Google SRE book, Addressing Cascading Failures, 2017](https://sre.google/sre-book/addressing-cascading-failures/))
- The IETF RateLimit header draft warns that "many throttled clients may come
  back at the very moment specified", says the same holds for `Retry-After`,
  and suggests jitter on the effective window.
  ([IETF draft-ietf-httpapi-ratelimit-headers-11, 2026-05-23](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt))

**Prior for the kit.** A rejection carries a `Retry-After` with jitter, never a
shared reset instant. Clients the team writes use capped exponential backoff
with full jitter. Restarts and reconnects after an outage are also jittered.

**Maps to.** `synchronized-retries`, `client-retry-behavior`,
`rejection-response`.

## Retries multiplied across layers and SDKs

**What happens.** Each layer of a call stack retries on its own, and client
SDKs retry by default, so one failed user action becomes many attempts at the
bottom of the stack. Retries are selfish: each one spends server capacity to
raise one caller's odds.

**Evidence.**
- AWS Builders' Library: five layers with three retries each can multiply
  database load by about 243 times; retry at one point in the stack, cap
  attempts, and use a local token bucket for retries, which the AWS SDK adopted
  in 2016.
  ([AWS Builders' Library, Marc Brooker, 2019-12-05](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter))
- The Google SRE book: at most three attempts per request, a per-client retry
  budget of 10 percent of requests (which caps growth at about 1.1 times
  instead of 3 times), and retries only at the layer directly above the one
  that rejects.
  ([Google SRE book, Handling Overload, 2017](https://sre.google/sre-book/handling-overload/))
- Anthropic's SDKs retry connection errors, rate limits and server errors
  twice by default, with exponential backoff, honoring `retry-after`.
  ([Anthropic docs, Claude API errors, no date verifiable](https://platform.claude.com/docs/en/api/errors))
- OpenAI's guide says to disable SDK retries or count them when managing
  retries yourself, and to cap both attempts and total retry time.
  ([OpenAI docs, rate limits guide, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits))
- Slack's 2022-02-22 incident: clients already used exponential backoff with
  jitter, yet automated retries still added load to an overloaded database
  tier and made recovery harder.
  ([Slack Engineering, 2022-04-26](https://slack.engineering/slacks-incident-on-2-22-22/))

**Prior for the kit.** Retry at one layer only, with a retry budget per client
or per service. Code that calls a provider through its SDK either turns off
the SDK's retries or counts them in the outbound bucket.

**Maps to.** `internal-service-calls`, `client-retry-behavior`,
`outbound-third-party`.

## Raising a throttle too fast during recovery

**What happens.** During an incident, a throttle buys room for caches to warm
and queues to drain. Raising it in one large step brings back the full load
before capacity has recovered, and the overload returns.

**Evidence.**
- Slack throttled client boot requests during the 2022-02-22 incident so the
  cache could refill. The first increase of the limit was too large and pushed
  database load past sustainable levels; the team lowered it and raised it in
  smaller steps.
  ([Slack Engineering, 2022-04-26](https://slack.engineering/slacks-incident-on-2-22-22/))
- Anthropic applies a ramp limit: usage on a model may grow by at most a step
  above the recent per-minute peak, and a sharp increase returns 429 even
  under the rate limit, with `error_code` set to `ramp_limit_exceeded`.
  ([Anthropic docs, rate limits, no date verifiable](https://platform.claude.com/docs/en/api/rate-limits))
- The Google SRE book notes that cold caches and slow-starting tasks make
  capacity lower right after a restart, and recommends ramping load slowly.
  ([Google SRE book, Addressing Cascading Failures, 2017](https://sre.google/sre-book/addressing-cascading-failures/))

**Prior for the kit.** A runbook for an emergency throttle says how to raise it
again: in steps, each held until latency and error rate are stable.

**Maps to.** `load-shedding`.

## Rejections that cost almost as much as the work

**What happens.** A limiter inside the app still pays for the connection, the
parsing, authentication and a worker for every request it rejects. Under a
flood, rejecting is not much cheaper than serving.

**Evidence.**
- The Google SRE book: rejecting over-quota requests is usually cheaper than
  serving them, but for some services rejecting costs nearly as much as
  processing.
  ([Google SRE book, Handling Overload, 2017](https://sre.google/sre-book/handling-overload/))
- Stripe's two load shedders reserve capacity for critical requests and shed
  lower-priority traffic with 503, separate from per-user rate limits.
  ([Stripe, 2017-03-30, may be stale](https://stripe.com/blog/rate-limiters))

**Prior for the kit.** Reject floods at the edge, before the app runs, and keep
overload shedding separate from caller limits.

**Maps to.** `ip-limit-at-the-edge/edge-enforces-ip-limit`, `load-shedding`.

## A rejection with the wrong status code

**What happens.** Limiters and gateways do not agree on what a rejection looks
like. A client that sees 503 treats it as an outage, a 403 looks like a
permission error, and a GraphQL throttle may arrive as 200 with an error in the
body. Clients then retry the wrong things or give up on the wrong things.

**Evidence.**
- nginx `limit_req` rejects with 503 by default; `limit_req_status` changes it.
  ([nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html))
- Envoy's rate limit filter returns 500 by default when the rate limit service
  errors and `failure_mode_deny` is on.
  ([Envoy docs, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/api-v3/extensions/filters/http/ratelimit/v3/rate_limit.proto))
- GitHub's Copilot limiter incident returned 403 for rate limited requests.
  ([GitHub, 2025-10-08](https://github.blog/news-insights/company-news/github-availability-report-september-2025/))
- Shopify notes that GraphQL can return 200 alongside a `THROTTLED` error, so
  clients must check the body.
  ([Shopify docs, GraphQL Admin API reference, API version 2026-10](https://shopify.dev/docs/api/admin-graphql/latest))
- Anthropic returns 429 with error type `rate_limit_error` for rate limits,
  ramp limits and the monthly spend cap, and separates them with
  `error.details.error_code`. The spend-cap 429 has no `retry-after`, because
  retrying cannot succeed until the month ends.
  ([Anthropic docs, rate limits, no date verifiable](https://platform.claude.com/docs/en/api/rate-limits))

**Prior for the kit.** Caller limits answer 429; overload shedding answers 503.
The body carries an error type that separates a rate limit from a quota, and a
quota rejection that cannot clear soon says so instead of inviting a retry.
Edge and gateway defaults are checked, not assumed.

**Maps to.** `rejection-response`, `load-shedding`.

## Counter writes lost in a store failover

**What happens.** Redis replicates asynchronously. A write acknowledged by the
primary may not reach the replica before a failover, so counters and buckets
on the promoted replica are behind: callers get extra allowance. A limiter that
reads from replicas sees stale counts all the time.

**Evidence.**
- Redis replication docs: replication is asynchronous, and `WAIT` does not make
  Redis strongly consistent; "acknowledged writes can still be lost during a
  failover".
  ([Redis docs, replication, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/))
- Redis Cluster specification: "Usually there are small windows where
  acknowledged writes can be lost." A minority partition can lose all writes
  made before the node timeout expires.
  ([Redis docs, cluster specification, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/))
- The same replication docs warn that a primary with persistence off and
  automatic restart comes back empty and wipes its replicas.
  ([Redis docs, replication, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/))
- ElastiCache Serverless documents a read-from-replica option and says it means
  accepting eventual consistency.
  ([AWS docs, ElastiCache troubleshooting, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html))

**Prior for the kit.** Accept partial refill on failover for rate limits; keep
quotas in a durable database. The limiter never reads from a replica.

**Maps to.** `distributed-limit` (state loss), `quota-ledger/durable-ledger`,
`identity-limit-one-server/atomic-shared-count`.

## Eviction that resets counters without an error

**What happens.** When Redis reaches `maxmemory`, its eviction policy deletes
keys. A deleted counter is a fresh, full bucket, and nothing reports an error.
The `volatile-*` policies evict only keys that have a TTL, and a limiter that
sets a TTL on every key makes all of them candidates. Under `noeviction`,
writes fail instead, which the limiter sees as a store error.

**Evidence.**
- Redis eviction docs list the policies (including `volatile-lru`,
  `allkeys-lru` and `noeviction`) and say "The volatile-xxx policies behave
  like noeviction if no keys have an associated expiration." Under
  `noeviction`, commands that add data return an error.
  ([Redis docs, key eviction, no date verifiable](https://redis.io/docs/latest/develop/reference/eviction/))
- AWS ElastiCache's engine parameters list "Default: volatile-lru" for
  `maxmemory-policy`, and the default parameter group cannot be changed.
  ([AWS docs, ElastiCache engine parameters, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/ParameterGroups.Engine.html))
- Redis scripting docs: when memory is over `maxmemory`, the first write in a
  script that uses more memory aborts the script.
  ([Redis docs, scripting with Lua, no date verifiable](https://redis.io/docs/latest/develop/programmability/eval-intro/))
- nginx `limit_req_zone` evicts the least recently used state when its shared
  memory zone is full, so the edge limiter can forget a key too.
  ([nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html))

**Prior for the kit.** The limiter's Redis runs with `maxmemory-policy
noeviction` and memory alerts, and an out-of-memory write error is handled as a
store outage. Managed Redis needs a custom parameter group because the default
evicts keys with a TTL. Edge zones are sized for the active key count.

**Maps to.** `distributed-limit/no-evicting-store`,
`distributed-limit/keys-expire`, `many-keys`.

## Script cache loss and script replication rules

**What happens.** A limiter that runs its Lua script by SHA gets `NOSCRIPT`
after a restart or failover, because the script cache is not persisted. If the
client treats that error as a store outage, a routine failover triggers the
outage behavior. Older Redis versions also refuse writes after `TIME` in a
script.

**Evidence.**
- "The Redis script cache is always volatile." It may be cleared on restart or
  when a replica is promoted, and applications must reload scripts after a
  `NOSCRIPT` error. `NOSCRIPT` inside a pipeline cannot be handled, so clients
  should use plain `EVAL` there.
  ([Redis docs, scripting with Lua, no date verifiable](https://redis.io/docs/latest/develop/programmability/eval-intro/))
- The same page: effects replication became the default in Redis 5.0 and
  verbatim replication was removed in Redis 7.0. With effects replication,
  `TIME` may be used freely in a script; under verbatim replication, a write
  after `TIME` is blocked with an error. Scripts block the whole server while
  they run, and every key a script touches must be passed in `KEYS` for
  correctness in Redis Cluster.
  ([Redis docs, scripting with Lua, no date verifiable](https://redis.io/docs/latest/develop/programmability/eval-intro/))

**Prior for the kit.** Require Redis 5.0 or later for a script that reads
`TIME` and then writes. Reload the script on `NOSCRIPT` and retry once before
calling it an outage. Keep the script short, and pass every key in `KEYS`.

**Maps to.** `distributed-limit/store-clock`, `redis-cluster`.

## Clocks that differ or jump

**What happens.** Instance clocks drift from each other, a promoted replica has
a different clock from the old primary, and an operator or NTP can step a
clock. A limiter that mixes clocks computes negative or huge elapsed times,
and Redis key expiry follows the wall clock too.

**Evidence.**
- Redis replication docs: Redis cannot rely on synced clocks between primary
  and replica, so replicas do not expire keys themselves and wait for the
  primary's deletes; a promoted replica starts expiring with its own clock.
  ([Redis docs, replication, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/))
- Redis `EXPIRE` docs: expiry is stored as absolute Unix timestamps; "For
  expires to work well, the computer time must be taken stable." Moving the
  clock forward expires keys at once.
  ([Redis docs, EXPIRE, no date verifiable](https://redis.io/docs/latest/commands/expire/))
- RFC 9110 allows `Retry-After` as an HTTP date or as delay seconds.
  ([IETF RFC 9110, 2022-06](https://www.rfc-editor.org/rfc/rfc9110))
- The RateLimit header draft prefers a delay in seconds because it does not
  rely on clock synchronization between client and server.
  ([IETF draft-ietf-httpapi-ratelimit-headers-11, 2026-05-23](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt))

**Prior for the kit.** One clock (the store's), elapsed time floored at zero,
and `Retry-After` in delay seconds, never an HTTP date.

**Maps to.** `distributed-limit/store-clock`,
`distributed-limit/elapsed-floor-zero`, `time-passed-in`,
`rejection-response`.

## A client IP taken from a header the client wrote

**What happens.** Behind a proxy, the socket address is the proxy, so the app
reads a forwarded header. Proxies append to `X-Forwarded-For` rather than
replace it, so the leftmost entries are whatever the client sent. A limiter
keyed on the leftmost entry gives every forged value a fresh bucket.

**Evidence.**
- Envoy: "Malicious clients can forge XFF." With `xff_num_trusted_hops` set to
  a number of trusted proxies, the trusted address is counted from the right.
  ([Envoy docs, HTTP header manipulation, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_conn_man/headers))
- nginx realip: with `real_ip_recursive on`, the client address becomes "the
  last non-trusted address sent in the request header field"; with it off, the
  last address in the header. The module is not built by default.
  ([nginx docs, ngx_http_realip_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_realip_module.html))
- AWS Application Load Balancer appends the client address by default and says
  the header "should be used with caution due to the potential for security
  risks". With client port preservation on, the entry carries a port, and IPv6
  addresses are bracketed, which breaks a parser that expects a bare address.
  ([AWS docs, ALB X-Forwarded headers, no date verifiable](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/x-forwarded-headers.html))
- Cloudflare appends to an existing `X-Forwarded-For` and recommends
  `CF-Connecting-IP`, which it sends only on traffic from its edge. A Worker
  can alter `CF-Connecting-IP`, and `True-Client-IP` in a stacked CDN "can be
  spoofed to any value" unless set by your own layer.
  ([Cloudflare docs, HTTP headers, 2026-10-28](https://developers.cloudflare.com/fundamentals/reference/http-headers/))

**Prior for the kit.** Take the client IP from the edge's own header or from
the forwarded header counted from the right by the number of trusted proxies,
and parse ports and brackets. The header is trusted only when the origin
accepts edge traffic only.

**Maps to.** `ip-limit-at-the-edge/client-ip-from-trusted-hop`.

## Direct calls to the origin past the edge

**What happens.** An edge limit protects only traffic that goes through the
edge. An attacker who finds the origin address (from DNS history, mail headers
or a scan) calls it directly, and every edge rule, including the IP limit, is
skipped.

**Evidence.**
- Cloudflare's origin protection page says an attacker who learns the origin
  IP bypasses its protections, notes that DNS history exposes pre-onboarding
  addresses, and recommends rotating the origin IP. It rates an allowlist of
  Cloudflare IP ranges and a secret header as moderately secure, and
  Authenticated Origin Pulls and Cloudflare Tunnel as very secure. Its advice
  is to "Explicitly block all traffic that does not come from" Cloudflare.
  ([Cloudflare docs, protect your origin server, 2026-10-02](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/))
- Cloudflare's Authenticated Origin Pulls docs, read through Cloudflare's own
  search result: the default global certificate is shared by all Cloudflare
  accounts, so it proves only that a request came from Cloudflare, not from
  your zone. Unconfirmed in detail: the page itself was not fetched; a
  zone-level certificate is the documented fix.
  ([Cloudflare docs, Authenticated Origin Pulls, no date verifiable](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/))

**Prior for the kit.** The origin accepts only edge traffic, by
zone-specific mutual TLS, a tunnel or a private network; an IP allowlist alone
is the weaker option. Rotate the origin address after moving behind an edge.

**Maps to.** `ip-limit-at-the-edge/origin-accepts-edge-only`.

## Many users behind one IPv4 address

**What happens.** Carrier-grade NAT, offices and universities put many
subscribers behind one IPv4 address. An IP limit or IP ban set for one person
blocks everyone sharing the address.

**Evidence.**
- RFC 6269 says IP reputation and blocking spread the penalty to every
  subscriber sharing an address, and that "penalty box solutions to service
  abuse simply will not work" under widespread sharing.
  ([IETF RFC 6269, 2011-06, old but unchanged in substance](https://www.rfc-editor.org/rfc/rfc6269))
- Discord blocks an IP address for a while after 10,000 invalid requests (401,
  403 or 429) in 10 minutes, a limit that a shared address reaches faster.
  ([Discord docs, rate limits, no date verifiable](https://docs.discord.com/developers/topics/rate-limits))
- Cloudflare offers an "IP with NAT support" characteristic for rate limiting
  rules on Business and Enterprise plans; the page does not explain how it
  works. Unconfirmed: the method was not found in the docs read.
  ([Cloudflare docs, rate limiting rules, 2026-08-25](https://developers.cloudflare.com/waf/rate-limiting-rules/))

**Prior for the kit.** An IP limit is sized for a shared address, and
verified identities are counted separately and strictly.

**Maps to.** `ip-limit-at-the-edge/shared-ip-headroom`.

## IPv6 addresses rotated inside a larger prefix

**What happens.** An IPv6 client can change the lower 64 bits of its address
at will, so per-address limits do nothing. Grouping by /64 fixes that, but a
subscriber is often given more than one /64 (a /56 holds 256 of them, a /48
holds 65,536), and rotating across them still multiplies the limit.

**Evidence.**
- RFC 6177 says end sites should get "at least one /64, and in most cases
  significantly more", and gives a /56 as an example for home sites.
  ([IETF RFC 6177, BCP 157, 2011-03](https://www.rfc-editor.org/rfc/rfc6177))
- Cloudflare's legacy rate limiting counted "Once an individual IPv4 address or
  IPv6 /64 IP range exceeds a rule threshold". That product is no longer
  available, and the current rules pages read did not state the IPv6 grouping.
  Unconfirmed: how current Cloudflare rate limiting rules group IPv6.
  ([Cloudflare docs, legacy rate limiting, 2026-06-05](https://developers.cloudflare.com/waf/reference/legacy/old-rate-limiting/))
- Cloudflare's IP Lists stop at /64 because "the lower 64 bits can often be
  changed by the end user".
  ([Cloudflare blog, 2020-07-22](https://blog.cloudflare.com/introducing-ip-lists/))

**Prior for the kit.** Key IPv6 by /64, and add a looser second limit on a
coarser prefix (for example /56) so one subscriber rotating across its
prefixes still meets a limit.

**Maps to.** `ip-limit-at-the-edge/ipv6-grouped-by-64`; new:
`ipv6-coarse-prefix-limit`.

## Fixed window bursts and sliding window approximation error

**What happens.** A fixed window resets all at once, so a caller can spend a
full window just before the boundary and another full window just after it:
up to twice the limit in a short span, and every waiting client is released at
the same instant. The sliding window counter that edges use instead is an
approximation that is wrong by a small, measurable amount.

**Evidence.**
- Kong's docs show a client sending its full allowance at the end of one fixed
  window and again at the start of the next, exceeding the configured rate
  over that span; Kong's default is the sliding window.
  ([Kong docs, rate limiting window types, no date verifiable](https://developer.konghq.com/gateway/rate-limiting/window-types/))
- Cloudflare measured its sliding window counter on about 400 million requests
  from 270,000 sources: "0.003% of requests have been wrongly allowed or rate
  limited", with an average difference from the real rate of about 6 percent.
  ([Cloudflare blog, 2017-06-07, describes the 2017 system](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/))
- AWS API Gateway uses a token bucket; nginx `limit_req` says "The limitation
  is done using the 'leaky bucket' method."
  ([AWS docs, API Gateway throttling, no date verifiable](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html);
  [nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html))
- redis-cell implements GCRA, which "doesn't depend on a background drip
  process" and returns a retry-after value; its README says it is in best
  effort maintenance.
  ([redis-cell README, no date verifiable](https://github.com/brandur/redis-cell))

**Prior for the kit.** Token bucket by default. Where an edge offers only
windows, prefer its sliding window counter and size the limit knowing a fixed
window can admit twice the limit across a boundary.

**Maps to.** `ip-limit-at-the-edge` (scene `window-edge`),
`synchronized-retries`, coverage map algorithm `gcra`.

## Edge and gateway limits that are approximate by design

**What happens.** CDN and gateway limiters keep counters per data center or
per node and update them with a delay. A client spread across data centers is
counted separately in each, and requests over the limit reach the origin before
the block applies. Teams that use these limits as quotas or cost controls get
overruns.

**Evidence.**
- Cloudflare: "Each data center maintains its own counters", except data
  centers in the same location; counters are not global.
  ([Cloudflare docs, request rate calculation, 2026-04-16](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/))
- Cloudflare rate limiting rules are "not designed to allow a precise number of
  requests to reach your origin server", and counter updates can lag by a few
  seconds.
  ([Cloudflare docs, rate limiting rules, 2026-08-25](https://developers.cloudflare.com/waf/rate-limiting-rules/))
- AWS API Gateway throttles and quotas are "applied on a best-effort basis and
  should be thought of as targets", not guaranteed ceilings.
  ([AWS docs, API Gateway throttling, no date verifiable](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html))
- Envoy's ratelimit service warns that its Memcache backend increments
  asynchronously, so a client can briefly exceed its quota.
  ([envoyproxy/ratelimit README, no date verifiable](https://github.com/envoyproxy/ratelimit))

**Prior for the kit.** Edge limits protect servers and are never the quota or
the spend control. A paid allowance lives in the ledger.

**Maps to.** `ip-limit-at-the-edge`, `quota-ledger/durable-ledger`,
`multi-region`.

## Per-instance limits multiplied by the instance count

**What happens.** A limit kept in one process (an Envoy local limit, an nginx
zone, an in-memory bucket) applies per instance. The effective limit is the
configured limit times the number of instances, and autoscaling or serverless
concurrency changes that number without any limit config changing.

**Evidence.**
- Envoy's local rate limit: "By default the rate limits are applied per Envoy
  process."
  ([Envoy docs, local rate limit filter, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/local_rate_limit_filter))
- nginx's `limit_req_zone` is a shared memory zone on one server; its `sync`
  parameter for sharing state is part of the commercial subscription.
  ([nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html))
- The Kubernetes Horizontal Pod Autoscaler sets replicas from the metric
  ratio, so doubling load relative to the target doubles pods: "Horizontal
  scaling means that the response to increased load is to deploy more Pods."
  ([Kubernetes docs, Horizontal Pod Autoscaling, no date verifiable](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/))
- AWS Lambda: "For each concurrent request, Lambda provisions a separate
  instance of your execution environment."
  ([AWS docs, Lambda concurrency, no date verifiable](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html))
- Envoy's architecture docs recommend a local token bucket in front of the
  global limit to absorb large bursts, with the global limit as the precise
  one.
  ([Envoy docs, global rate limiting, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting))

**Prior for the kit.** Caller limits live in a shared store. A per-instance
limit is allowed only as a coarse first layer or as the outage fallback, sized
as the limit divided by the expected instance count.

**Maps to.** `identity-limit-one-server/atomic-shared-count`, `kubernetes`,
`serverless-functions`, `distributed-limit/outage-behavior-per-route`.

## Serverless functions exhausting store connections

**What happens.** Each concurrent serverless invocation has its own execution
environment. If each opens its own Redis connection, connections grow with
concurrency, every cold start pays a TLS handshake, and connections left open
by recycled environments pile up on the store.

**Evidence.**
- AWS Lambda provisions one execution environment per concurrent request, runs
  code outside the handler once per environment, and reuses the environment
  for later requests; the default account limit is 1,000 concurrent executions
  per Region.
  ([AWS docs, Lambda concurrency, no date verifiable](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html))
- ElastiCache: the first request on a new connection is slower because of TLS
  and authentication, and "you should consider using connection pooling or
  reusing existing Valkey or Redis OSS connections".
  ([AWS docs, ElastiCache troubleshooting, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html))
- Upstash's SDK talks to Redis over HTTP and keeps an in-memory cache of
  blocked identifiers, which persists only while a function stays warm and
  must be created outside the handler.
  ([Upstash docs, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features))

**Prior for the kit.** On serverless, create the store client outside the
handler, use an HTTP-based store or a pooler, and set the function's
concurrency cap knowingly, because the cap bounds connections too.

**Maps to.** `serverless-functions`.

## Hot keys and hot slots

**What happens.** One large caller's key lives on one shard, so its traffic
cannot be spread. Hash tags that keep a tenant's keys in one slot for a
multi-key script also put all of that tenant's load on one shard.

**Evidence.**
- Redis Cluster hashes each key to one of 16,384 slots; a hash tag hashes only
  the part between braces so related keys share a slot, and multi-key
  operations need keys in one slot.
  ([Redis docs, cluster specification, no date verifiable](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/))
- ElastiCache Serverless throttles a hot slot above about 30,000 ECPUs per
  second for simple commands, and a script touching keys in different slots
  fails with `CROSSSLOT`.
  ([AWS docs, ElastiCache troubleshooting, no date verifiable](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html))

**Prior for the kit.** Measure per-key load before sharding. For a dominant
caller, lease batches of tokens to instances and accept the stated overshoot.

**Maps to.** `hot-key`, `redis-cluster`, `high-request-rate`.

## Overshoot when regions count separately

**What happens.** Exact global counting needs a cross-region round trip per
request. Systems that avoid it count per region and reconcile later, so a
caller spread across regions gets more than the limit until the counts meet.

**Evidence.**
- Upstash's multi-region limiter checks the nearest database, replicates state
  asynchronously with CRDTs, and says "there is no way to guarantee" the limit
  is not exceeded.
  ([Upstash docs, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features))
- Cloudflare keeps counters per data center rather than globally.
  ([Cloudflare docs, request rate calculation, 2026-04-16](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/))
- Envoy's quota-based global limiting shares a global limit through periodic
  load reports and quota assignments; the docs say no open source reference
  implementation exists.
  ([Envoy docs, global rate limiting, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting))

**Prior for the kit.** Give each region a share of the limit or count locally
with a stated overshoot; quotas keep one home region or split allowances.

**Maps to.** `multi-region`.

## Rejections cached and served to other callers

**What happens.** If a proxy or CDN stores a 429, it serves that rejection to
other callers of the same URL until it expires. The HTTP specs forbid storing
a 429, and the common CDNs do not cache it by default, so the real risk comes
from rules that override origin headers or cache every status.

**Evidence.**
- RFC 6585 says a 429 response "MUST NOT be stored by a cache".
  ([IETF RFC 6585, 2012-04](https://www.rfc-editor.org/rfc/rfc6585))
- RFC 9111 lets caches use heuristic freshness only for status codes defined
  as heuristically cacheable, or for responses marked cacheable.
  ([IETF RFC 9111, 2022-06](https://www.rfc-editor.org/rfc/rfc9111))
- CloudFront caches 404, 414, 500, 501, 502, 503 and 504 by default, and 400,
  403, 405, 412 and 415 only with `max-age` or `s-maxage`; 429 is in neither
  list. A 503 from a shedder is cached for the error caching minimum TTL,
  default 10 seconds.
  ([AWS docs, CloudFront 4xx and 5xx handling, no date verifiable](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HTTPStatusCodes.html))
- Cloudflare caches 200, 206, 301, 302, 303, 404 and 410 by default; "All other
  status codes are not cached by default."
  ([Cloudflare docs, default cache behavior, 2026-09-14](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/))
- Cloudflare's status code TTL setting, which can cover a range such as 400 to
  499, "overrides cache instructions sent by the origin web server".
  ([Cloudflare docs, status code TTL, 2026-09-04](https://developers.cloudflare.com/cache/how-to/configure-cache-status-code/))
- nginx `proxy_cache_valid any` caches every status code; upstream headers
  have priority unless `proxy_ignore_headers` is set.
  ([nginx docs, ngx_http_proxy_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_valid))
- The RateLimit header draft says clients should ignore RateLimit fields on
  responses that come from cache.
  ([IETF draft-ietf-httpapi-ratelimit-headers-11, 2026-05-23](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt))

**Prior for the kit.** Send `Cache-Control: no-store` on 429 and on shedding
503s, and also audit CDN and proxy cache rules for status code TTLs, "cache
everything" rules and `proxy_cache_valid any`, because those can override the
header.

**Maps to.** `rejections-not-cached`.

## Rate limit headers that drift from the standard

**What happens.** The `RateLimit` headers are still a draft whose shape has
changed between revisions, and products implement different revisions or
their own `X-RateLimit-*` names. Clients built against one shape misread
another, and a partition key in the header can reveal who the caller is.

**Evidence.**
- The current revision is draft-ietf-httpapi-ratelimit-headers-11, dated
  2026-05-23, an active working group document that expires on 2026-11-24
  (nine days after this research). It defines `RateLimit-Policy` (parameters
  `q`, `qu`, `w`, `pk`) and `RateLimit` (`r`, `t`, `pk`). An early review of
  revision 10 was marked "Not ready". A revision after 11 may appear soon;
  check before building.
  ([IETF datatracker, read 2026-11-15](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/))
- The draft: if both `Retry-After` and `RateLimit` are present, `Retry-After`
  takes precedence. It also warns that counting 401 and 403 responses against
  quota lets a client probe another user's traffic, and that partition keys
  with identifying data need care.
  ([IETF draft-ietf-httpapi-ratelimit-headers-11, 2026-05-23](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt))
- Envoy's `enable_x_ratelimit_headers` implements `DRAFT_VERSION_03`, an early
  individual draft, and is off by default.
  ([Envoy docs, version 1.41.0-dev, no date verifiable](https://www.envoyproxy.io/docs/envoy/latest/api-v3/extensions/filters/http/ratelimit/v3/rate_limit.proto))
- Providers use their own names: Anthropic `anthropic-ratelimit-*` with RFC
  3339 reset times, OpenAI `x-ratelimit-*`, Discord `X-RateLimit-*` with a
  bucket and scope. Discord says limits "should not be hard coded into your
  app".
  ([Anthropic docs, rate limits, no date verifiable](https://platform.claude.com/docs/en/api/rate-limits);
  [OpenAI docs, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits);
  [Discord docs, no date verifiable](https://docs.discord.com/developers/topics/rate-limits))

**Prior for the kit.** Emit the revision current at build time and record its
number with the kit version; never put a raw API key or user ID in the
partition key. Outbound clients read the provider's own headers.

**Maps to.** `rejection-response`, `outbound-third-party`.

## A cached "limited" verdict that outlives its window or its scope

**What happens.** To save store calls, limiters cache "this key is over the
limit" locally. If the cached verdict does not expire at the window reset, or
is stored under a broader key than the limit it came from, callers stay
blocked after the limit has cleared, or callers who never hit it are blocked.

**Evidence.**
- GitHub, April 2026: an internal service exceeded an upstream API's rate
  limits, a caching bug kept the rate-limited state active after the limit
  window ended, and the limit was applied to all users instead of one
  installation. The fix disabled the cache and moved to per-installation
  credentials. A client update that tripled or quadrupled calls to an internal
  endpoint exhausted the limit faster.
  ([GitHub, 2026-05-14](https://github.blog/news-insights/company-news/github-availability-report-april-2026))
- Envoy's ratelimit service has an optional local cache of over-limit keys that
  skips Redis for them.
  ([envoyproxy/ratelimit README, no date verifiable](https://github.com/envoyproxy/ratelimit))
- Upstash's ephemeral cache denies blocked identifiers without calling Redis
  until their reset time.
  ([Upstash docs, no date verifiable](https://upstash.com/docs/redis/sdks/ratelimit-ts/features))

**Prior for the kit.** A cached over-limit verdict carries the exact key it was
computed for and expires at that limit's reset. For a provider's limit, the
local key is the provider's own scope (the credential or installation).

**Maps to.** `outbound-third-party`; new: `local-block-cache-expires`.

## Metrics labeled by caller

**What happens.** A metric labeled with the caller's key creates one time
series per caller. With many callers, the metrics system runs out of memory or
becomes too slow to query, and the limiter's own dashboards fail during the
incident they should explain.

**Evidence.**
- Prometheus: "Do not use labels to store dimensions with high cardinality",
  such as user IDs or email addresses.
  ([Prometheus docs, metric and label naming, no date verifiable](https://prometheus.io/docs/practices/naming/))
- Prometheus instrumentation guidance says to "keep the cardinality of your
  metrics below 10" for most metrics and gives a per-user quota example as too
  many series.
  ([Prometheus docs, instrumentation, no date verifiable](https://prometheus.io/docs/practices/instrumentation/))
- Envoy's ratelimit service warns that its `detailed_metric` option can produce
  large numbers of metrics.
  ([envoyproxy/ratelimit README, no date verifiable](https://github.com/envoyproxy/ratelimit))

**Prior for the kit.** Labels are route, plan and outcome; the caller's key
goes in logs.

**Maps to.** `distributed-limit/caller-not-a-metric-label`,
`decisions-counted-and-logged`.

## Double charging, or free work, on retries

**What happens.** A client retries a metered request after a timeout. Without
an idempotency key, the retry is charged again. With a key but without a
stored outcome, other problems appear: two copies of the same request running
at once, a key reused with a different body, or a retry of a failed and
refunded request that runs the work again and is never charged.

**Evidence.**
- Stripe saves the status code and body of the first request with a key once
  the endpoint starts executing: "Retries with the same key return the saved
  response, including 500 errors." Keys can be pruned after 24 hours, a reused
  key with different parameters is an error, and nothing is saved for
  validation failures or concurrent conflicts, which can be retried.
  ([Stripe docs, idempotent requests, no date verifiable](https://docs.stripe.com/api/idempotent_requests))
- The IETF Idempotency-Key draft, revision 08: a repeat while the first
  request is still processing "SHOULD reply with an HTTP 409 status code"; a
  key reused with a different payload gets 422; resources must publish their
  expiry policy.
  ([IETF datatracker, draft-ietf-httpapi-idempotency-key-header-08, 2026-10-22](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/))
- Stripe meter events deduplicate by `identifier`: "Stripe enforces uniqueness
  within a rolling period of at least 24 hours."
  ([Stripe docs, create a billing meter event, API version 2026-10-28](https://docs.stripe.com/api/billing/meter-event/create))

**Prior for the kit.** The idempotency record stores the outcome with the
charge. A retry of a completed request replays the stored response; a retry
while the first runs gets 409; a different body under the same key gets 422.
Retrying a refunded failure either replays the failure or is a new charge,
never free work.

**Maps to.** `quota-ledger/idempotent-charge`,
`quota-ledger/refund-on-failure`; new: `idempotency-stores-outcome`.

## Rejected and failed requests that still consume

**What happens.** Providers often count rejected, failed or timed-out requests
against the limit, or against a separate abuse limit. A client that retries in
a tight loop never recovers, and an IP that sends many rejected requests gets
banned outright.

**Evidence.**
- OpenAI: "Unsuccessful requests contribute to your per-minute limit".
  ([OpenAI docs, rate limits guide, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits))
- Discord blocks an IP address after 10,000 requests answered 401, 403 or 429
  within 10 minutes, except 429s with shared scope.
  ([Discord docs, rate limits, no date verifiable](https://docs.discord.com/developers/topics/rate-limits))
- GitHub GraphQL requests that run past 10 seconds are terminated and deduct
  extra points from the next hour's primary limit.
  ([GitHub docs, GraphQL rate and query limits, no date verifiable](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api))
- The RateLimit header draft notes that counting 401 and 403 against quota lets
  a client probe another user's usage.
  ([IETF draft-ietf-httpapi-ratelimit-headers-11, 2026-05-23](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt))

**Prior for the kit.** Each limit states whether rejected and failed requests
consume from it, and the published docs say so. Outbound clients assume a
provider counts failures until its docs say otherwise.

**Maps to.** `rejection-response`, `outbound-third-party`, `login-otp-reset`;
new: `rejected-requests-counted-policy`.

## LLM provider token limits counted differently from the bill

**What happens.** LLM providers limit requests and tokens per minute, but they
count tokens at different moments and by different rules. A local budget that
copies one provider's rule misjudges another: it may reserve output that the
provider does not count, or ignore output the provider counts in advance.
Errors can also arrive after a 200 has started streaming.

**Evidence.**
- OpenAI counts a request toward the token limit using the larger of
  `max_tokens` and an estimate from the request's characters, so a large
  output cap consumes the limit even when unused. Limits apply per
  organization and project.
  ([OpenAI docs, rate limits guide, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits))
- Anthropic uses a token bucket and limits requests, input tokens and output
  tokens per minute per organization. Input tokens are estimated at the start
  and adjusted during the request; cache reads do not count toward the input
  limit. "The max_tokens parameter does not factor into OTPM rate limit
  calculations"; output is counted as it is produced. Monthly spend caps
  return 429 with no `retry-after`.
  ([Anthropic docs, rate limits, no date verifiable](https://platform.claude.com/docs/en/api/rate-limits))
- Anthropic separates 429 (rate limit) from 529 (API overloaded across all
  users), and says a streamed response can fail after the API has returned 200.
  ([Anthropic docs, Claude API errors, no date verifiable](https://platform.claude.com/docs/en/api/errors))

**Prior for the kit.** Charge an input estimate before the call and settle
actual usage after it, on every stream end including mid-stream errors. For the
outbound bucket toward a provider, model that provider's own counting rule.

**Maps to.** `llm-token-budget/estimate-before-call`,
`llm-token-budget/settle-on-any-end`, `outbound-third-party`.

## Cost limits for GraphQL and batches

**What happens.** One GraphQL or batch request can do the work of thousands of
simple requests, so a per-request count lets a caller exhaust the server with
a few calls. Providers compute a cost before execution and limit by cost and
by concurrency.

**Evidence.**
- GitHub computes a query's point cost before execution by assuming every
  connection returns its `first` or `last` limit, divides by 100, caps a call
  at 500,000 nodes, and allows 5,000 points per hour per user. Secondary limits
  say "no more than 100 concurrent requests are allowed" and cap CPU time.
  ([GitHub docs, GraphQL rate and query limits, no date verifiable](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api))
- Shopify requires bucket capacity for the requested cost before a query runs,
  then "the bucket is refunded the difference between the requested cost and
  the actual cost". No single query may exceed 1,000 points.
  ([Shopify docs, GraphQL Admin API rate limits, no date verifiable](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits))

**Prior for the kit.** Compute cost before execution from the query's worst
case, cap the cost of one request, and limit concurrency per caller as well.
Shopify's pattern (reserve the worst case, refund after) is the reservation
approach the kit lists as `reservation-for-unknown-cost`.

**Maps to.** `batch-and-graphql`, `identity-limit-one-server/cost-per-route`,
`reservation-for-unknown-cost`.

## Login limits that lock out the real user

**What happens.** Credential endpoints need tight limits, but a lockout after a
few failures lets anyone who knows a username lock its owner out, and IP
penalties hit everyone behind a shared address.

**Evidence.**
- NIST SP 800-63B (revision 4) requires limiting consecutive failed attempts on
  one authenticator to at most 100 and then disabling that authenticator until
  it is rebound; "The limit of 100 attempts is an upper bound." It suggests bot
  challenges, increasing waits, and risk signals to avoid locking out
  legitimate users.
  ([NIST SP 800-63B, page rendered 2025-08-26](https://pages.nist.gov/800-63-4/sp800-63b.html))
- RFC 6269 warns that penalty boxes block other users of a shared address on
  their first attempt.
  ([IETF RFC 6269, 2011-06](https://www.rfc-editor.org/rfc/rfc6269))

**Prior for the kit.** Growing waits per account, per IP and per pair; a hard
cap on consecutive failures per authenticator no higher than 100 where NIST
applies; recovery for the real user.

**Maps to.** `login-otp-reset`.

## Contradictions with the SPEC

Status, 2026-11-15: all six were applied to SPEC.md and the coverage map,
along with the five proposed slugs. The text below records the findings as
they were before the fix.

1. **Eviction on a dedicated limiter Redis.** SPEC section 3.3, must-have
   `distributed-limit/no-evicting-store`: "The limiter's Redis is not shared
   with a cache that evicts keys under memory pressure." A dedicated instance
   can still evict: Redis `volatile-*` policies evict keys that have a TTL, the
   must-have `distributed-limit/keys-expire` gives every limiter key a TTL, and
   AWS ElastiCache's default `maxmemory-policy` is `volatile-lru`. The check
   should be that the limiter's Redis runs `noeviction` and treats an
   out-of-memory write error as a store outage.
   Sources: [Redis eviction docs](https://redis.io/docs/latest/develop/reference/eviction/),
   [ElastiCache engine parameters](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/ParameterGroups.Engine.html).
2. **IPv6 grouping premise.** SPEC section 3.1: "One subscriber controls a
   whole /64, so IPv6 addresses are grouped by /64." RFC 6177 says end sites
   get at least one /64 and in most cases more, with a /56 as the home example,
   so one subscriber may control 256 or more /64 prefixes and get that many
   buckets. Grouping by /64 is necessary but not sufficient.
   Source: [RFC 6177](https://www.rfc-editor.org/rfc/rfc6177).
3. **Where the cached-429 risk comes from.** SPEC section 4,
   `rejections-not-cached`: "A 429 has `Cache-Control: no-store`, or a CDN may
   serve the rejection to other callers." RFC 6585 already forbids storing a
   429, and CloudFront and Cloudflare do not cache it by default. The cases
   that do cache it (a Cloudflare status code TTL, which overrides origin cache
   headers, or nginx `proxy_cache_valid any` with `proxy_ignore_headers`) are
   not stopped by `no-store`. The check needs a second part: CDN and proxy
   cache rules do not cache 4xx responses on limited routes.
   Sources: [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585),
   [Cloudflare status code TTL](https://developers.cloudflare.com/cache/how-to/configure-cache-status-code/),
   [CloudFront status codes](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HTTPStatusCodes.html).
4. **What edge products use.** SPEC section 3.1: the edge algorithm is
   "usually a fixed window or a sliding window counter"; coverage map section
   7: fixed window and sliding window counter are "what edge products use".
   The kit's own local edge, nginx `limit_req`, is a leaky bucket; AWS API
   Gateway is a token bucket; Cloudflare uses a sliding window approximation;
   Kong defaults to a sliding window. The scene `window-edge` is still useful,
   but the claim should say edges use a mix.
   Sources: [nginx limit_req](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html),
   [API Gateway throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html).
5. **Account lockout on login.** Coverage map entry `login-otp-reset`:
   "Accounts are not locked." NIST SP 800-63B requires disabling an
   authenticator after at most 100 consecutive failed attempts. The entry
   should say that systems under NIST guidance need a hard cap, set high and
   paired with growing waits and recovery.
   Source: [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html).
6. **Retried request after a refund.** SPEC section 3.4: "A client that repeats
   a request with the same idempotency key hits the unique index and is not
   charged again", together with the must-have
   `quota-ledger/refund-on-failure`. If the first attempt's work failed and was
   refunded, a retry with the same key is not charged and, unless the outcome
   is stored, runs the work for free. Stripe stores and replays the first
   outcome, including 500s, and the IETF Idempotency-Key draft adds 409 for an
   in-flight duplicate and 422 for a different payload. The measured run
   ("a retried request charged once") should also cover a retry after a
   refunded failure.
   Sources: [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests),
   [IETF Idempotency-Key draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/).

Checked and consistent: the coverage map entry `kubernetes` says ingress-nginx
was retired in March 2026. The Kubernetes project announced best-effort
maintenance until March 2026 and no releases or security fixes after it
([Kubernetes blog, 2025-11-11](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/)).
The exact date of 2026-03-24 came from a search result for a later Kubernetes
post and was not read directly.

## Sources

| Source | Publisher | Date |
|---|---|---|
| [Google Cloud incident report, Service Control, 2025-06-12](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW) | Google Cloud | 2025-06-13 |
| [GitHub availability report: September 2025](https://github.blog/news-insights/company-news/github-availability-report-september-2025/) | GitHub | 2025-10-08 |
| [GitHub availability report: April 2026](https://github.blog/news-insights/company-news/github-availability-report-april-2026) | GitHub | 2026-05-14 |
| [Cloudflare incident on June 20, 2024](https://blog.cloudflare.com/cloudflare-incident-on-june-20-2024) | Cloudflare | 2024-06-26 |
| [Deep dive into Cloudflare's September 12 dashboard and API outage](https://blog.cloudflare.com/deep-dive-into-cloudflares-sept-12-dashboard-and-api-outage/) | Cloudflare | 2025-09-13 |
| [Slack's incident on 2-22-22](https://slack.engineering/slacks-incident-on-2-22-22/) | Slack Engineering | 2022-04-26, updated 2022-04-27 |
| [Summary of the AWS service event in us-east-1, December 7, 2021](https://aws.amazon.com/message/12721/) | AWS | 2021-12-10 |
| [Timeouts, retries, and backoff with jitter](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter) | AWS Builders' Library | 2019-12-05 |
| [Exponential backoff and jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/) | AWS Architecture Blog | 2015-03-04 (old) |
| [Handling Overload](https://sre.google/sre-book/handling-overload/) | Google, Site Reliability Engineering | 2017 (old) |
| [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) | Google, Site Reliability Engineering | 2017 (old) |
| [Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters) | Stripe | 2017-03-30 (old) |
| [How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/) | Cloudflare | 2017-06-07 (old) |
| [Introducing IP Lists](https://blog.cloudflare.com/introducing-ip-lists/) | Cloudflare | 2020-07-22 |
| [Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/) | Cloudflare docs | 2026-08-25 |
| [Request rate calculation](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/) | Cloudflare docs | 2026-04-16 |
| [Rate limiting (previous version)](https://developers.cloudflare.com/waf/reference/legacy/old-rate-limiting/) | Cloudflare docs | 2026-06-05 |
| [Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/) | Cloudflare docs | 2026-10-28 |
| [Protect your origin server](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/) | Cloudflare docs | 2026-10-02 |
| [Authenticated Origin Pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/) | Cloudflare docs | no date verifiable (seen through search only) |
| [Default cache behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/) | Cloudflare docs | 2026-09-14 |
| [Status code TTL](https://developers.cloudflare.com/cache/how-to/configure-cache-status-code/) | Cloudflare docs | 2026-09-04 |
| [Scripting with Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/) | Redis | no date verifiable |
| [Redis replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/) | Redis | no date verifiable |
| [Key eviction](https://redis.io/docs/latest/develop/reference/eviction/) | Redis | no date verifiable |
| [Redis cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/) | Redis | no date verifiable |
| [EXPIRE](https://redis.io/docs/latest/commands/expire/) | Redis | no date verifiable |
| [Engine specific parameters](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/ParameterGroups.Engine.html) | AWS, ElastiCache docs | no date verifiable |
| [Common troubleshooting steps and best practices](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/wwe-troubleshooting.html) | AWS, ElastiCache docs | no date verifiable |
| [Throttle requests to your REST APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html) | AWS, API Gateway docs | no date verifiable |
| [HTTP headers and Application Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/x-forwarded-headers.html) | AWS, Elastic Load Balancing docs | no date verifiable |
| [How CloudFront processes HTTP 4xx and 5xx status codes](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HTTPStatusCodes.html) | AWS, CloudFront docs | no date verifiable |
| [Understanding Lambda function scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html) | AWS, Lambda docs | no date verifiable |
| [Global rate limiting](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting) | Envoy | docs version 1.41.0-dev, no date verifiable |
| [Rate limit filter configuration (rate_limit.proto)](https://www.envoyproxy.io/docs/envoy/latest/api-v3/extensions/filters/http/ratelimit/v3/rate_limit.proto) | Envoy | docs version 1.41.0-dev, no date verifiable |
| [Local rate limit filter](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/local_rate_limit_filter) | Envoy | docs version 1.41.0-dev, no date verifiable |
| [HTTP header manipulation (x-forwarded-for)](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_conn_man/headers) | Envoy | docs version 1.41.0-dev, no date verifiable |
| [envoyproxy/ratelimit README](https://github.com/envoyproxy/ratelimit) | Envoy project (originally Lyft) | no date verifiable |
| [ngx_http_realip_module](https://nginx.org/en/docs/http/ngx_http_realip_module.html) | nginx | no date verifiable |
| [ngx_http_limit_req_module](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) | nginx | no date verifiable |
| [ngx_http_proxy_module, proxy_cache_valid](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_valid) | nginx | no date verifiable |
| [Rate limiting window types](https://developer.konghq.com/gateway/rate-limiting/window-types/) | Kong | no date verifiable |
| [redis-cell README](https://github.com/brandur/redis-cell) | redis-cell project | no date verifiable |
| [Ratelimit features](https://upstash.com/docs/redis/sdks/ratelimit-ts/features) | Upstash | no date verifiable |
| [Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) | Kubernetes | no date verifiable |
| [Ingress NGINX retirement: what you need to know](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/) | Kubernetes | 2025-11-11 |
| [RFC 6177, IPv6 address assignment to end sites](https://www.rfc-editor.org/rfc/rfc6177) | IETF | 2011-03 (old) |
| [RFC 6269, Issues with IP address sharing](https://www.rfc-editor.org/rfc/rfc6269) | IETF | 2011-06 (old) |
| [RFC 6585, Additional HTTP status codes](https://www.rfc-editor.org/rfc/rfc6585) | IETF | 2012-04 |
| [RFC 9110, HTTP semantics](https://www.rfc-editor.org/rfc/rfc9110) | IETF | 2022-06 |
| [RFC 9111, HTTP caching](https://www.rfc-editor.org/rfc/rfc9111) | IETF | 2022-06 |
| [RateLimit header fields for HTTP, draft 11](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-11.txt) and [its datatracker page](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/) | IETF httpapi working group | 2026-05-23, expires 2026-11-24 (may be superseded soon) |
| [The Idempotency-Key HTTP header field, draft 08](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) | IETF httpapi working group | 2026-10-22, expires 2027-04-25 |
| [Idempotent requests](https://docs.stripe.com/api/idempotent_requests) | Stripe docs | no date verifiable |
| [Create a billing meter event](https://docs.stripe.com/api/billing/meter-event/create) | Stripe docs | API version 2026-10-28 shown; no page date |
| [Metric and label naming](https://prometheus.io/docs/practices/naming/) | Prometheus | no date verifiable |
| [Instrumentation](https://prometheus.io/docs/practices/instrumentation/) | Prometheus | no date verifiable |
| [Rate limits](https://platform.claude.com/docs/en/api/rate-limits) | Anthropic, Claude API docs | no date verifiable |
| [Claude API errors](https://platform.claude.com/docs/en/api/errors) | Anthropic, Claude API docs | no date verifiable |
| [Rate limits guide](https://developers.openai.com/api/docs/guides/rate-limits) | OpenAI docs | no date verifiable |
| [GraphQL Admin API rate limits](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits) | Shopify docs | no date verifiable |
| [GraphQL Admin API reference](https://shopify.dev/docs/api/admin-graphql/latest) | Shopify docs | API version 2026-10 |
| [Rate limits and query limits for the GraphQL API](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api) | GitHub docs | no date verifiable |
| [Rate limits](https://docs.discord.com/developers/topics/rate-limits) | Discord developer docs | no date verifiable |
| [NIST SP 800-63B, Authentication and Authenticator Management](https://pages.nist.gov/800-63-4/sp800-63b.html) | NIST | page rendered 2025-08-26 |

Not used: secondary write-ups found during the search (ByteByteGo, DEV
Community, Pragmatic Engineer, status aggregators) pointed to some of the
sources above and are not cited for any claim. A March 2026 Copilot rate limit
misconfiguration surfaced in search results was not found in GitHub's March
2026 report and is left out as unconfirmed.
