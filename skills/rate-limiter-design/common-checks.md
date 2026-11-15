# Common checks

These checks apply to every step. Each has a slug, a failure class (see
[failure-classes.md](failure-classes.md)) and the condition an audit checks.
Sources are listed under each check.

| Check | Class |
|---|---|
| `empty-key-decided` | `standing-bypass` |
| `log-only-rollout` | `blocks-legitimate-callers` |
| `rejection-response` | `blocks-legitimate-callers` |
| `rejections-not-cached` | `blocks-legitimate-callers` |
| `enforcement-off-switch` | `blocks-legitimate-callers` |
| `rejected-requests-counted-policy` | `blocks-legitimate-callers` |
| `inbound-limit-rejects-not-waits` | `blocks-legitimate-callers` |
| `health-and-internal-exempt` | `blocks-legitimate-callers` |
| `retry-jitter-and-limit-headers` | `scale-or-attack-only` |
| `limit-change-staged` | `scale-or-attack-only` |
| `recorded-reason-for-each-limit` | `operability` |
| `decisions-counted-and-logged` | `operability` |
| `limits-in-config` | `operability` |
| `time-passed-in` | `operability` |

## `empty-key-decided`

The design states what a request with no key gets (no client address, no
identity): it is rejected, or counted under one explicit shared key with its
own limit. It never skips the limit silently. nginx does not count a request
whose key is empty, and Spring Cloud Gateway lets an empty key through unless
configured.

Sources: [nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html);
[Spring Cloud Gateway RequestRateLimiterGatewayFilterFactory.java at v5.0.4, 2026-10-22](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/factory/RequestRateLimiterGatewayFilterFactory.java#L51-L63).

## `log-only-rollout`

A new limit first runs in a mode that records what it would reject and rejects
nothing. Enforcement starts after the would-reject rate has been reviewed. A
log-only limit is evaluated beside the enforced limits and never stops them
from running: in Envoy and in nginx's dry-run mode, a log-only match has
short-circuited or changed enforcement. The rollout test sends traffic that a
log-only and an enforced limit both match, and checks that the enforced one
still rejects.

Sources: [Envoy pull request #46390, 2026-08-24](https://github.com/envoyproxy/envoy/pull/46390);
[nginx ngx_http_limit_req_module.c at release-1.31.8, 2026-10-21](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L276-L285).

## `rejection-response`

A caller limit answers 429; overload shedding answers 503. `Retry-After` is in
delay seconds, never an HTTP date. The body has a machine-readable error type
that separates a rate limit from a quota, and the request ID. A quota
rejection that cannot clear soon says so instead of inviting a retry. Edge and
gateway defaults are checked, not assumed: nginx `limit_req` and ASP.NET Core
answer 503 and an HAProxy deny answers 403 unless configured, and several
libraries send no `Retry-After` by default.

Sources: [RFC 6585, 2012-04](https://www.rfc-editor.org/rfc/rfc6585);
[RFC 9110, 2022-06](https://www.rfc-editor.org/rfc/rfc9110);
[ASP.NET Core RateLimiterOptions.cs at v10.0.15, 2026-10-21](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/RateLimiting/src/RateLimiterOptions.cs#L35-L41);
[HAProxy configuration.txt at v3.5-dev12, 2026-11-12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/doc/configuration.txt#L16430-L16446).

## `rejections-not-cached`

Two parts. A 429 or shedding 503 has `Cache-Control: no-store`. And CDN and
proxy cache rules do not cache 4xx and 503 responses on limited routes: a
status code TTL, a "cache everything" rule, or nginx `proxy_cache_valid any`
with ignored headers overrides `no-store`, and then one caller's rejection is
served to others. RFC 6585 already forbids caching a 429, which is why the
second part is the one that fails in practice.

Sources: [RFC 6585, 2012-04](https://www.rfc-editor.org/rfc/rfc6585);
[Cloudflare docs, status code TTL, 2026-09-04](https://developers.cloudflare.com/cache/how-to/configure-cache-status-code/);
[nginx docs, proxy_cache_valid, no date verifiable](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache_valid).

## `enforcement-off-switch`

A switch turns enforcement off without a deploy, and an invalid limit
configuration falls back to the last valid one. In the three incident reports
below, a limit or quota change that rejected valid requests caused the outage,
and the fix waited on a deploy or a rollback.

Sources: [Google Cloud incident report, 2025-06-13](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW);
[GitHub availability report for September 2025, published 2025-10-08](https://github.blog/news-insights/company-news/github-availability-report-september-2025/);
[Cloudflare incident of 2024-06-20, published 2024-06-26](https://blog.cloudflare.com/cloudflare-incident-on-june-20-2024).

## `limit-change-staged`

A change to limits, keys or limiter code is rolled out like a deploy:
validated before it propagates and staged by percentage. Needed once more than
one team or more than a few instances depend on the limiter.

Sources: the same three incident reports as `enforcement-off-switch`.

## `rejected-requests-counted-policy`

Each limit states whether rejected and failed requests consume from it, and
the published documentation says the same. Libraries decide this silently and
differently: a token bucket does not deduct on rejection, while a window
counter that increments first counts every rejected request, so a client that
keeps retrying never gets back under the limit.

Sources: [OpenAI docs, rate limits, no date verifiable](https://developers.openai.com/api/docs/guides/rate-limits);
[express-rate-limit advisory GHSA-j3cq-92fq-qg5f, 2026-10-29](https://github.com/express-rate-limit/express-rate-limit/security/advisories/GHSA-j3cq-92fq-qg5f).

## `inbound-limit-rejects-not-waits`

On inbound traffic the limiter rejects at once with `Retry-After`, and the
client waits. Waiting in the server holds a worker per waiting request and turns
a flood into a queue. Several JVM, .NET and Node limiters default to waiting or
have a queue setting, so an audit reads it. Waiting belongs to outbound
shaping (coverage map entry [`outbound-third-party`](coverage-map.md#outbound-third-party)),
where the queue has a bound and each call a deadline.

Sources: [Resilience4j RateLimiterConfig.java at v2.4.0, 2026-03-14](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/RateLimiterConfig.java#L152-L156);
[.NET FixedWindowRateLimiterOptions.cs at v10.0.15, 2026-10-20](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/FixedWindowRateLimiterOptions.cs#L38-L44).

## `health-and-internal-exempt`

Health checks and internal callers are exempt or have their own limits. A
load balancer whose health check gets a 429 removes a healthy instance. An
exempt route is reachable only from inside the private network: routed through
the public edge, an exempt health check is an unlimited path to the origin that
any caller can flood.

## `retry-jitter-and-limit-headers`

`Retry-After` has jitter and is never a reset instant shared by every caller,
or rejected callers retry together. The `RateLimit` and `RateLimit-Policy`
headers follow the IETF draft current at build time, and the design records
which revision (draft 11, dated 2026-05-23, was current on 2026-11-15 and
expires 2026-11-24). The partition key in the RateLimit headers is an opaque
value per policy, never a raw API key or user ID or a hash of one, because a
hash of a small key space can be reversed.

Sources: [IETF draft-ietf-httpapi-ratelimit-headers, datatracker, read 2026-11-15](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/);
[AWS Architecture Blog, exponential backoff and jitter, 2015-03-04](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/).

## `recorded-reason-for-each-limit`

Each limit has a recorded reason: where its number came from. The method is in
[choosing-the-numbers.md](choosing-the-numbers.md).

## `decisions-counted-and-logged`

Decisions are counted by route, plan and outcome. Each rejection is logged with
key, limit, route and request ID. The caller's key goes in logs, never in a
metric label, because one label value per caller exhausts the metrics system.

Sources: [Prometheus docs, metric and label naming, no date verifiable](https://prometheus.io/docs/practices/naming/).

## `limits-in-config`

No limit is a literal in route code. Limits come from configuration or the
database, so they change without a code edit and can be read by an audit.

## `time-passed-in`

The algorithm takes the current time as an argument instead of reading a
clock, so tests run without sleeping and every implementation can be checked
against the same cases.
