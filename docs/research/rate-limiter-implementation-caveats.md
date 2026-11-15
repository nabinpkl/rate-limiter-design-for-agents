# Rate limiter implementation caveats

Research date: 2026-11-15.

This file records what the code of popular, production rate limiters actually
does, and the bugs, advisories and surprising defaults their own trackers
show. It complements
[rate-limiting-failure-modes.md](rate-limiting-failure-modes.md), which
collects failure modes from postmortems, vendor docs and RFCs. That file asks
"how do limiters fail in production"; this one asks "what do the limiters
people install get right and wrong in their code, and which kit must-haves do
they meet out of the box".

How to use it:

- Each section names one caveat and groups the evidence across repos. It has
  four parts: what the code does (with file citations at a tag or commit),
  what goes wrong (issues, advisories, changelog entries), the prior the kit
  should take, and the kit slug it maps to. A slug the kit does not have yet
  is written as "new: <proposed-slug>".
- "Library notes for blueprints" gives one paragraph per included library, for
  an agent designing on that stack.
- "Contradictions with the SPEC" lists findings that disagree with SPEC.md.
- Code claims cite a file at a tag or commit, so they hold after the code
  changes. Line anchors point at the tag that was read.
- "Inference" marks a conclusion drawn from reading code that no test, issue
  or document states. Treat it as a lead to verify, not a fact.
- All dates are calendar dates as GitHub or the registry reports them.

## Repos included

A repo is included when at least two of these hold: (a) a named company or
large project runs it in production; (b) a large dependent or download count;
(c) it is the built-in limiter of a widely deployed proxy or framework. It
also needs a release or a human-merged commit since 2025-05-15, or must be a
stable part of a maintained product. Counts were read on 2026-11-15.

| Repo | Version read | Language | Qualification evidence |
|---|---|---|---|
| Envoy local and global rate limit filters (envoyproxy/envoy) | tag v1.40.2, 2026-10-27 | C++ | (c) built-in filters of Envoy. (b) 5,809,921,028 pulls of the envoyproxy/envoy image (Docker Hub, read 2026-11-15). Limiter PRs merged 2026-11-02 and 2026-11-09. |
| envoyproxy/ratelimit (Lyft's rate limit service) | main at commit 3dfe2f9, 2026-11-13 | Go | (a) README: in production at Lyft. (b) 14,665,015 image pulls (Docker Hub, read 2026-11-15). (c) the reference service for Envoy's global filter; Istio's sample deploys it ([istio samples at 1.32.0, 2026-11-09](https://github.com/istio/istio/blob/1.32.0/samples/ratelimit/rate-limit-service.yaml#L116)). Human-merged commit 2026-11-11. No tagged release since 2020. |
| nginx `ngx_http_limit_req_module` (nginx/nginx) | tag release-1.31.8, 2026-10-21 | C | (c) nginx's built-in request limiter. (b) 13,594,176,367 pulls of library/nginx (Docker Hub, read 2026-11-15). |
| HAProxy stick tables and frequency counters (haproxy/haproxy) | tag v3.5-dev12, 2026-11-12 (development branch) | C | (c) HAProxy's built-in rate tracking. (b) 1,138,747,987 pulls of library/haproxy (Docker Hub, read 2026-11-15). Commits 2026-11-13. |
| Traefik RateLimit middleware (traefik/traefik) | tag v3.7.19, 2026-11-13 | Go | (c) built-in middleware of Traefik. (b) 3,604,528,777 pulls of library/traefik (Docker Hub, read 2026-11-15). |
| Kong rate-limiting plugin, open source (Kong/kong) | tag 3.9.4, 2026-10-12 | Lua | (c) bundled plugin of Kong Gateway. (b) 364,100,929 pulls of library/kong (Docker Hub, read 2026-11-15). |
| Sentinel (alibaba/Sentinel) | tag 1.8.10, 2026-05-21 | Java | (a) README "Who is using" names Alibaba Group ([README at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/README.md#L173-L178)). (b) 3,909 dependent repositories of sentinel-core ([GitHub dependents](https://github.com/alibaba/Sentinel/network/dependents), read 2026-11-15). Human commit 2026-05-27. |
| Bucket4j (bucket4j/bucket4j) | tag 8.22.0, 2026-11-03 | Java | (b) 5,690 dependent repositories on legacy coordinates and 460 on current ones ([GitHub dependents](https://github.com/bucket4j/bucket4j/network/dependents), read 2026-11-15). (c) ships as a built-in RateLimiter of Spring Cloud Gateway ([Bucket4jRateLimiter.java at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/ratelimit/Bucket4jRateLimiter.java)). Maintainer merge 2026-10-26. |
| Resilience4j RateLimiter (resilience4j/resilience4j) | tag v2.4.0, 2026-03-14 | Java | (a) README lists Deutsche Telekom, AOL, PlayStation Network and others for the library as a whole ([README at v2.4.0](https://github.com/resilience4j/resilience4j/blob/v2.4.0/README.adoc#L615-L624)). (b) 561 dependents of resilience4j-ratelimiter 2.2.0 (deps.dev, read 2026-11-15). Human commit 2026-10-30. |
| Guava RateLimiter (google/guava) | tag v33.8.0, 2026-11-02 | Java | (a) Google's own library. (b) 9,101 dependents of guava 33.4.0-jre (deps.dev, read 2026-11-15); this counts all of Guava, not RateLimiter use. Stable part of a maintained library. |
| Spring Cloud Gateway RequestRateLimiter (spring-cloud/spring-cloud-gateway) | tag v5.0.4, 2026-10-22 (EDT) | Java, Lua | (c) built-in filter of Spring Cloud Gateway. (b) 1,110 dependent repositories of the webflux gateway starter ([GitHub dependents](https://github.com/spring-cloud/spring-cloud-gateway/network/dependents), read 2026-11-15). |
| Python `limits` (alisaifee/limits), with Flask-Limiter and slowapi as front ends | limits 5.8.0, 2026-02-05; Flask-Limiter 4.1.1, 2025-12-06; slowapi v0.1.10, 2026-06-13 | Python | (b) limits 42,167,093, Flask-Limiter 7,272,419 and slowapi 24,252,761 downloads in the last month (pypistats, read 2026-11-15). (a) Apache Airflow's FAB provider requires Flask-Limiter ([pyproject.toml](https://github.com/apache/airflow/blob/main/providers/fab/pyproject.toml), file commit 2026-11-05); MLflow requires slowapi ([pyproject.toml](https://github.com/mlflow/mlflow/blob/master/pyproject.toml), no date verifiable). |
| rack-attack (rack/rack-attack) | tag v6.8.0, 2025-10-14 | Ruby | (a) GitLab's Gemfile ([gitlabhq Gemfile](https://github.com/gitlabhq/gitlabhq/blob/master/Gemfile), repo commit 2026-10-23) and Mastodon's initializer ([rack_attack.rb](https://github.com/mastodon/mastodon/blob/main/config/initializers/rack_attack.rb), changed 2026-09-23). (b) 159,636,870 total downloads (rubygems.org API, read 2026-11-15). PR merged 2026-11-12. |
| Rails built-in `rate_limit` (rails/rails, actionpack) | tag v8.1.4.1, 2026-11-04 | Ruby | (c) built into Rails; the generated authentication controller uses it ([sessions_controller.rb.tt at v8.1.4.1](https://github.com/rails/rails/blob/v8.1.4.1/railties/lib/rails/generators/rails/authentication/templates/app/controllers/sessions_controller.rb.tt#L3)). (b) actionpack 855,914,284 total downloads (rubygems.org API, read 2026-11-15). |
| System.Threading.RateLimiting (dotnet/runtime) and the ASP.NET Core rate limiting middleware (dotnet/aspnetcore) | runtime v10.0.15 at commit a3788b7, 2026-10-20; aspnetcore v10.0.15 at commit 547fc16, 2026-10-21 (released 2026-11-10) | C# | (c) built into ASP.NET Core. (b) 272,438,945 NuGet downloads of System.Threading.RateLimiting (NuGet search API, read 2026-11-15). |
| golang.org/x/time/rate (golang/time) | tag v0.16.0, 2026-08-19 | Go | (b) 13,253 importing modules ([pkg.go.dev](https://pkg.go.dev/golang.org/x/time/rate?tab=importedby), read 2026-11-15). (a) Kubernetes client-go builds its QPS throttle on it ([throttle.go](https://github.com/kubernetes/client-go/blob/master/util/flowcontrol/throttle.go), file commit 2021-08-25). (c) Traefik's in-memory limiter uses it. Human change reviewed 2025-09-16. |
| express-rate-limit (express-rate-limit/express-rate-limit) | tag v8.7.4, 2026-11-09 | TypeScript | (b) 370,753,697 npm downloads in the last month (npm API, read 2026-11-15). (a) n8n ([package.json](https://github.com/n8n-io/n8n/blob/master/packages/cli/package.json), commit 2026-11-13) and cal.com ([package.json](https://github.com/calcom/cal.com/blob/main/package.json), commit 2026-10-28) depend on it. |
| rate-limiter-flexible (animir/node-rate-limiter-flexible) | tag v11.4.1, 2026-11-10 | JavaScript | (b) 18,034,079 npm downloads in the last month (npm API, read 2026-11-15). (a) the Canadian Digital Service's GC Forms API depends on it ([package.json](https://github.com/cds-snc/forms-api/blob/main/package.json), commit 2026-10-21). This is the weakest adopter evidence in the table. |
| @upstash/ratelimit (upstash/ratelimit-js) | tag v2.2.1, 2026-11-12 | TypeScript, Lua | (b) 12,435,323 npm downloads in the last month (npm API, read 2026-11-15). (a) Dub depends on it ([apps/web/package.json](https://github.com/dubinc/dub/blob/main/apps/web/package.json), commit 2026-10-26). |
| @nestjs/throttler (nestjs/throttler) | tag v6.7.1, 2026-09-24 | TypeScript | (c) the limiter the official NestJS docs install ([rate-limiting.md](https://github.com/nestjs/docs.nestjs.com/blob/master/content/security/rate-limiting.md), commit 2026-10-27). (b) 24,457,354 npm downloads in the last month (npm API, read 2026-11-15). |

## Repos excluded

- Istio: has no limiter code of its own; its samples configure Envoy's filters and deploy envoyproxy/ratelimit ([productpage_envoy_ratelimit.yaml at 1.32.0, 2026-11-09](https://github.com/istio/istio/blob/1.32.0/samples/bookinfo/policy/productpage_envoy_ratelimit.yaml#L27)).
- gubernator (mailgun/gubernator, now gubernator-io/gubernator): mailgun's repo is archived (last push 2024-04-19); the maintained fork is active but shows 0 to 2 dependent repositories and no proxy ships it, so it meets only the adopter criterion (Mailgun).
- redis-cell (brandur/redis-cell): active (v0.5.0, 2025-11-24) but has no named adopter, small download counts and no proxy that ships it.
- django-ratelimit (jsocol/django-ratelimit): last release v4.1.0 on 2023-07-24 and no commit since 2023-12-05, so it fails the activity bar despite 2,583,403 downloads in the last month.
- uber-go/ratelimit: last release v0.3.1 on 2024-03-04 and last commit on 2024-04-30, so it fails the activity bar.
- ulule/limiter: last release v3.11.2 on 2023-05-24, so it fails the activity bar.
- go-redis/redis_rate: last commit 2023-04-02, so it fails the activity bar.
- Kong rate-limiting-advanced: closed source, so only its docs were read; it appears under Kong as a docs claim, not as code.

## Caller clocks used where the store's clock belongs

**What the code does.**
- @upstash/ratelimit computes the window bucket with the client's
  `Date.now()` and passes the same value into the Lua scripts as `now` for the
  sliding window and token bucket. Redis `TIME` is never read.
  ([single.ts at v2.2.1, 2026-11-12](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/single.ts#L193))
- Traefik's Redis limiter (added in v3.4.0) passes the node's
  `time.Now().UnixMicro()` into its Lua token bucket.
  ([redis_limiter.go at v3.7.19, 2026-11-13](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/redis_limiter.go#L100-L106))
- Bucket4j's compare-and-swap proxy managers (used for Redis through
  Lettuce, Jedis and Redisson, and for Hazelcast and Memcached) inject
  `TimeMeter.SYSTEM_MILLISECONDS` when no client clock is configured, so the
  bucket state is computed on the application server's wall clock. The
  `ClientSideConfig` default documents a null client clock that means "use the
  server clock", which the CAS path overrides.
  ([AbstractCompareAndSwapBasedProxyManager.java at 8.22.0, 2026-11-03](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/distributed/proxy/generic/compare_and_swap/AbstractCompareAndSwapBasedProxyManager.java#L188-L193);
  [ClientSideConfig.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/distributed/proxy/ClientSideConfig.java#L82-L91))
- envoyproxy/ratelimit picks the fixed window from each service instance's
  `time.Now().Unix()`.
  ([time.go at 3dfe2f9, 2026-11-13](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/utils/time.go#L25-L26))
- Python `limits` stamps Redis and MongoDB moving-window entries with the
  client's `time.time()`, while its Redis fixed and sliding windows rely on
  Redis TTLs, which run on the store's clock.
  ([storage/redis.py at 5.8.0, 2026-02-05](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/redis.py#L242-L262);
  [storage/mongodb.py at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/mongodb.py#L236-L278))
- Spring Cloud Gateway's script reads `redis.call('TIME')[1]` unless a test
  passes a time, and the Java caller passes an empty string, so production
  uses the Redis server's seconds.
  ([request_rate_limiter.lua at v5.0.4, 2026-10-22](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/resources/META-INF/scripts/request_rate_limiter.lua#L8))
- In-process limiters read a monotonic clock: Envoy
  (`monotonicTime()`), nginx (`CLOCK_MONOTONIC` since 2018), HAProxy (its own
  forward-only date), Guava (`Stopwatch`), Resilience4j (`nanoTime`), .NET
  (`Stopwatch.GetTimestamp`) and Go's `time.Now`, which carries a monotonic
  reading.
  ([token_bucket_impl.cc at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/common/common/token_bucket_impl.cc#L103-L105);
  [ngx_times.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/core/ngx_times.c#L90-L100);
  [clock.c at v3.5-dev12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/src/clock.c#L182-L250);
  [RateLimiterHelper.cs at v10.0.15](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/RateLimiterHelper.cs#L13-L39))
- Bucket4j's local buckets default to `SYSTEM_MILLISECONDS` (wall clock);
  nanoTime is opt-in.
  ([LocalBucketBuilder.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/local/LocalBucketBuilder.java#L61-L62))

**What goes wrong.**
- Spring Cloud Gateway issues
  [#2411](https://github.com/spring-cloud/spring-cloud-gateway/issues/2411)
  and #2412 (both opened 2021-10-21) reported that ten gateway nodes with
  different clocks made Redis refill tokens unexpectedly. The fix moved the
  script to Redis `TIME`
  ([commit ad22f98, 2021-10-21](https://github.com/spring-cloud/spring-cloud-gateway/commit/ad22f98125)).
- Inference: in Upstash, Traefik's Redis mode and Bucket4j over Redis, a node
  whose clock runs ahead refills buckets that other nodes then spend, and a
  node whose clock runs behind sees no refill.

**Prior for the kit.** A shared bucket reads the store's clock inside the
script. Every popular library that passes the caller's clock into a shared
store is a library where `distributed-limit/store-clock` is missed out of the
box, and an audit should say so.

**Maps to.** `distributed-limit/store-clock`, `time-passed-in`.

## A clock that steps back, credited twice

**What the code does.**
- golang.org/x/time/rate floors elapsed time at zero: `advance()` uses `t`
  as `last` when `t` is before the stored `last`. But a successful
  reservation then stores `lim.last = t` unconditionally, so the stored time
  moves back and the same interval is credited again by the next call.
  ([rate.go at v0.16.0, 2026-08-19](https://github.com/golang/time/blob/v0.16.0/rate/rate.go#L387-L401) and
  [#L375](https://github.com/golang/time/blob/v0.16.0/rate/rate.go#L375))
- Traefik's Redis Lua does the same: `if t < last then last = t`, computes
  zero elapsed time, and writes the earlier `t` back.
  ([lua.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/lua.go#L41-L47))
- Spring Cloud Gateway computes `delta = math.max(0, now - last_refreshed)`
  and then writes `now` as the new timestamp even when it is earlier.
  ([request_rate_limiter.lua at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/resources/META-INF/scripts/request_rate_limiter.lua#L17-L25))
- Bucket4j does it right: `normalizeRefillTime` keeps the previous refill
  time when the current time is not later, so the bucket stalls and nothing is
  credited twice.
  ([BucketState64BitsInteger.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/BucketState64BitsInteger.java#L660-L665))
- nginx separates two cases: a step back of more than 60 seconds is treated
  as a system time change and resets `last` to now; a smaller one counts as
  zero elapsed time and keeps the later `last`. The commit explains that
  workers cache time per event loop, so another worker may already have
  stored a later time.
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L445-L452);
  [commit 7b9bc5d, 2018-05-30](https://github.com/nginx/nginx/commit/7b9bc5d4d1c061095a2391dbe32cf4d205c031bc))
- Sentinel's sliding window returns a fresh bucket that is never stored when
  a timestamp maps to an older bucket, with a comment that the case should
  not happen. Inference: hits recorded while the clock is behind are lost, so
  the limit under-counts.
  ([LeapArray.java at 1.8.10, 2026-05-21](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/statistic/base/LeapArray.java#L197-L200))

**What goes wrong.**
- golang/go [#65508](https://github.com/golang/go/issues/65508) (opened
  2024-02-04, still open) reports that the limiter admits more than
  configured under many goroutines. A comment dated 2026-10-25 reproduces it
  on v0.16.0 without goroutines: calls with out-of-order times grant 7 events
  where the configuration allows 6. The proposed fix (clamp `t` to the stored
  `last`) breaks two existing tests that expect the extra tokens, and its
  change list (CL 714520) is not merged.
- golang/go [#71360](https://github.com/golang/go/issues/71360) (opened
  2025-01-21) shows the same mechanism under lock contention: `time.Now()` is
  read before the lock, so stale times move `last` back. The reporter
  measured 1,445,521 events allowed against about 2,000 expected. It was
  closed the same day with no fix in the thread.

**Prior for the kit.** Flooring elapsed time at zero is not enough. The
stored refill time is the later of the stored value and now, so a step back
neither adds nor removes tokens on the call that sees it or on any later
call. The vector case for a clock that steps back needs a fourth operation
after the step back, at a later time, that would detect a double credit.

**Maps to.** `distributed-limit/elapsed-floor-zero` (the mechanism in the
SPEC needs this sharpening; see "Contradictions with the SPEC").

## Rejected requests that still consume

**What the code does.**
- Count first, then compare:
  - express-rate-limit calls `store.increment(key)` and then rejects when
    `totalHits > limit`
    ([rate-limit.ts at v8.7.4, 2026-11-09](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/rate-limit.ts#L431)).
  - `limits` fixed window increments by the cost and then compares
    ([strategies.py at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/limits/strategies.py#L144-L163)).
  - Kong's Redis policy runs `INCR` (and `EXPIRE` on the first hit) before
    the decision
    ([policies/init.lua at 3.9.4, 2026-10-12](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua#L406-L414)).
  - rack-attack increments on every request and throttles when the count
    passes the limit
    ([throttle.rb at v6.8.0, 2025-10-14](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/throttle.rb#L25-L49)).
  - Rails `rate_limit` increments and then compares
    ([rate_limiting.rb at v8.1.4.1, 2026-11-04](https://github.com/rails/rails/blob/v8.1.4.1/actionpack/lib/action_controller/metal/rate_limiting.rb#L66-L90)).
  - Upstash's fixed window runs `INCRBY` even when over the limit
    ([lua-scripts/single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts#L1-L25)).
- envoyproxy/ratelimit keeps incrementing over-limit keys unless
  `STOP_CACHE_KEY_INCREMENT_WHEN_OVERLIMIT` is set; it defaults to false.
  ([settings.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/settings/settings.go#L117))
- Limiters that do not charge a rejection: Upstash's sliding window rejects
  without incrementing; its token bucket rejects an oversized request without
  deducting
  ([lua-scripts/single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts#L77-L90)).
  HAProxy does not count a request denied before it is tracked; a maintainer
  wrote that the 429 is returned "before incrementing"
  ([haproxy issue #1277, opened 2021-06-01](https://github.com/haproxy/haproxy/issues/1277)).
  Token buckets (Envoy, Spring Cloud Gateway, Traefik, Bucket4j) do not
  deduct on rejection.

**What goes wrong.**
- Upstash PR [#161](https://github.com/upstash/ratelimit-js/pull/161)
  (opened 2026-09-18 by a maintainer, open) says that weighted requests on
  fixedWindow, slidingWindow and cachedFixedWindow are still counted first and
  rejected afterwards.
- Inference: with count-first semantics a client that keeps sending while
  limited keeps its window full, which matters most for sliding windows,
  where today's rejections raise tomorrow's weighted count.

**Prior for the kit.** Whether a rejected request consumes is a choice each
limit states, and libraries make it silently and differently. A token bucket
does not deduct on rejection. A window counter that counts first must say so
in the published limits.

**Maps to.** `rejected-requests-counted-policy`.

## Store failure defaults that differ by library

**What the code does.**

| Limiter | Default on store error | Source |
|---|---|---|
| Envoy global filter | Open: `failure_mode_deny` defaults to false. When set to deny, the status is 500 by default (`status_on_error`). | [rate_limit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/ratelimit/v3/rate_limit.proto#L62-L69) |
| envoyproxy/ratelimit | No fallback of its own: a Redis error panics, is recovered and returned to Envoy as a gRPC error, so Envoy's setting decides. | [service/ratelimit.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/service/ratelimit.go#L642-L667) |
| Kong rate-limiting | Open: `fault_tolerant` defaults to true, which the schema says disables limiting until the store recovers; false gives 500. | [schema.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/schema.lua#L93) |
| Traefik with Redis | Closed: any Redis error answers 500 "Could not insert/update bucket". | [rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L150-L156) |
| Spring Cloud Gateway | Open and silent: `onErrorResume` logs and returns "allowed, tokens -1". | [RedisRateLimiter.java at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/ratelimit/RedisRateLimiter.java#L269-L275) |
| @upstash/ratelimit | Open on timeout: the timer resolves `success: true` with `reason: "timeout"`. A Redis error that arrives first makes `limit()` throw. | [ratelimit.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/ratelimit.ts#L350-L374) |
| express-rate-limit | Closed: `passOnStoreError` defaults to false, so the error reaches the Express error handler and the client gets 500. | [rate-limit.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/rate-limit.ts#L441-L451) |
| rate-limiter-flexible | Neither: the promise rejects with the raw Error, which the caller must tell apart from a limit rejection; `insuranceLimiter` replays the call on a fallback limiter. | [RateLimiterInsuredAbstract.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterInsuredAbstract.js#L26-L55) |
| Flask-Limiter and slowapi | Closed: `swallow_errors` defaults to false, so the request errors. `in_memory_fallback_enabled` switches to a per-process limiter and probes for recovery with exponential backoff. | [_extension.py at 4.1.1](https://github.com/alisaifee/flask-limiter/blob/4.1.1/flask_limiter/_extension.py#L1142-L1168); [extension.py at v0.1.10](https://github.com/laurentS/slowapi/blob/v0.1.10/slowapi/extension.py#L141-L143) |
| rack-attack | Open for connection errors only: `Redis::BaseConnectionError` is rescued and the request passes; other Redis errors propagate. | [redis_proxy.rb at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/store_proxy/redis_proxy.rb#L62-L66) |
| Rails `rate_limit` | Open and silent: the Redis cache store's failsafe returns nil and the nil count admits the request. | [redis_cache_store.rb at v8.1.4.1](https://github.com/rails/rails/blob/v8.1.4.1/activesupport/lib/active_support/cache/redis_cache_store.rb#L490-L503) |
| Sentinel cluster mode | Local fallback: `fallbackToLocalWhenFail` defaults to true; with it off, the request passes. | [ClusterFlowConfig.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/ClusterFlowConfig.java#L40); [FlowRuleChecker.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/FlowRuleChecker.java#L147-L207) |

**What goes wrong.**
- rack-attack issue [#511](https://github.com/rack/rack-attack/issues/511)
  (opened 2020-12-20, open): an `OOM command not allowed` error from a full
  Redis is not a connection error, so it propagates and takes the app down.
  This is the out-of-memory case the kit's `noeviction` rule must handle.
- rack-attack PR [#577](https://github.com/rack/rack-attack/pull/577)
  (opened 2022-03-18, open, 9 reactions) argues that rescuing per store call
  costs one timeout per call per throttle on every request during an outage,
  and proposes a cooldown.
- rack-attack PR [#721](https://github.com/rack/rack-attack/pull/721) (merged
  2026-11-12, not yet released): with dalli 4 and 5 the Fail2Ban ban write
  raised a marshal error that the proxy swallowed, so bans silently never
  applied while throttles kept working.
- Rails PR [#58558](https://github.com/rails/rails/pull/58558) (opened
  2026-08-25, open) documents that the null store, the generated test
  environment's default, turns `rate_limit` off entirely.
- Traefik issue [#12043](https://github.com/traefik/traefik/issues/12043)
  (opened 2025-09-05, open, 9 reactions) asks for health tracking so a Redis
  outage does not fail every request.
- Upstash PRs [#165](https://github.com/upstash/ratelimit-js/pull/165) and
  [#166](https://github.com/upstash/ratelimit-js/pull/166) (opened 2026-10-19
  and 2026-10-20, open) would add an `allowOnError` option because an error
  and a timeout behave differently today.
- Kong's rate-limiting-advanced docs say that on a Redis outage the plugin
  falls back to local counters and users can exceed the limit
  ([Kong docs, rate-limiting-advanced, no date verifiable](https://developer.konghq.com/plugins/rate-limiting-advanced/)).

**Prior for the kit.** No library defaults to the kit's local fallback sized
by instance count. The defaults split between open, closed and "throw", and
several are silent (no metric, only a log line). An audit reads the library's
actual default and treats an unconfigured default as
`distributed-limit/outage-behavior-per-route` missed, and the absence of a
counter as `distributed-limit/outage-counted` missed. Errors that are not
connection errors (out of memory, script errors) take the same outage path.

**Maps to.** `distributed-limit/outage-behavior-per-route`,
`distributed-limit/outage-counted`, `distributed-limit/no-evicting-store`.

## Store timeouts measured in seconds

**What the code does.**
- @upstash/ratelimit: `timeout` defaults to 5,000 ms
  ([ratelimit.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/ratelimit.ts#L129)).
- envoyproxy/ratelimit: `REDIS_TIMEOUT` defaults to 10 seconds, far longer
  than the 20 ms Envoy waits for the service by default, so Envoy gives up
  and applies its failure mode long before the service does
  ([settings.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/settings/settings.go#L246);
  [rate_limit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/ratelimit/v3/rate_limit.proto#L62-L64)).
- Traefik: Redis read and write timeouts default to 3 seconds and dial to 5
  seconds
  ([ratelimit.md at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/docs/content/reference/routing-configuration/http/middlewares/ratelimit.md#L207-L209)).
- rate-limiter-flexible: `RLWrapperTimeouts` defaults to 0 (no timeout), and
  the cluster limiter waits 5,000 ms for the master process
  ([RLWrapperTimeouts.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RLWrapperTimeouts.js#L12-L34);
  [RateLimiterCluster.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterCluster.js#L186-L189)).
- Short timeouts exist where the limiter sits on the request path of a proxy:
  Envoy's 20 ms and Sentinel's 20 ms token client request timeout
  ([ClusterConstants.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-cluster/sentinel-cluster-common-default/src/main/java/com/alibaba/csp/sentinel/cluster/ClusterConstants.java#L44-L45)).

**What goes wrong.** A store that is slow but not down adds the full timeout
to every request before the outage behavior applies. With a 5 to 10 second
timeout the limiter turns a slow Redis into a slow API (inference from the
defaults; no issue found that measures it).

**Prior for the kit.** The store call has a timeout in tens of milliseconds,
set explicitly, because library defaults are in seconds or absent.

**Maps to.** `distributed-limit/store-timeout`.

## Read, decide and write that are not one step

**What the code does.**
- Kong's `local` and `cluster` policies read usage in the access phase and
  increment later in a zero-delay timer, so concurrent requests all see the
  count from before any of them
  ([handler.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/handler.lua#L126-L217);
  [policies/init.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua#L300-L329)).
- rack-attack: when the store's increment returns nil, `do_count` writes 1
  in a separate call
  ([cache.rb at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/cache.rb#L76-L89)).
- `limits` on memcached has no compare-and-swap: `incr` falls back to `add`
  and retries `incr` if `add` loses. Its in-memory sliding window increments,
  re-checks and decrements on a lost race, and a code comment admits that
  near the window edge fewer requests than expected are allowed
  ([memcached.py at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/memcached.py#L160-L197);
  [memory.py at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/memory.py#L184-L215)).
- Bucket4j over Redis reads the state, computes the new state in Java and
  writes it with a Lua compare-and-swap, retrying on mismatch. Retries were
  unbounded (`Integer.MAX_VALUE`) until a limit and a retry strategy were
  added in 8.16.0
  ([LuaScripts.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-redis/bucket4j-redis-common/src/main/java/io/github/bucket4j/redis/consts/LuaScripts.java#L42-L48);
  [release 8.16.0, 2025-12-28](https://github.com/bucket4j/bucket4j/releases/tag/8.16.0)).
- One-call atomic designs: rate-limiter-flexible's Redis Lua (`SET NX EX`,
  `INCRBY`, `PTTL`), Spring Cloud Gateway's single script, Traefik's Redis
  script, Upstash's scripts, and `limits`' Redis scripts
  ([RateLimiterRedis.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterRedis.js#L4-L12)).
- envoyproxy/ratelimit and rack-attack pipeline `INCRBY` and `EXPIRE`
  without a transaction; the decision uses the atomic `INCRBY` result
  ([fixed_cache_impl.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/redis/fixed_cache_impl.go#L183-L219);
  [redis_proxy.rb at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/store_proxy/redis_proxy.rb#L33-L40)).

**What goes wrong.**
- rate-limiter-flexible
  [v11.4.0](https://github.com/animir/node-rate-limiter-flexible/releases/tag/v11.4.0)
  (2026-11-08): the Prisma and Drizzle stores were not atomic and concurrent
  requests could get past the limit. The library now ships classes named
  `NonAtomic` for Redis (v9.1.0, 2026-02-01) and others.
- Kong PR [#10559](https://github.com/Kong/kong/pull/10559) (merged
  2023-05-31) replaced a GET-then-INCR race in the Redis policy with one Lua
  call. PR [#11859](https://github.com/Kong/kong/pull/11859) (merged
  2023-11-07) fixed counters incremented twice under `sync_rate`.
- `limits`
  [HISTORY.rst at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/HISTORY.rst):
  5.3.0 (2025-06-13) fixed a race that removed unexpired in-memory
  moving-window entries; 4.5 (2025-04-03) fixed a dictionary mutated during
  iteration while expiring entries.
- Bucket4j issue [#603](https://github.com/bucket4j/bucket4j/issues/603)
  (opened 2026-07-22, open): a hot key costs two Redis round trips per retry
  and can livelock, and a request can exhaust its retry budget and be rejected
  while tokens remain. In
  [#410](https://github.com/bucket4j/bucket4j/issues/410) (opened 2023-10-03)
  the maintainer declined moving the math into Lua because Redis Lua 5.1
  numbers lose 64-bit precision.
- golang/go #65508 and #71360 (previous section) are races between reading
  the time and taking the lock.

**Prior for the kit.** Read, decide and write run in one script call. A
library that computes in the client and writes back (CAS, timer increments,
separate add and incr) misses `identity-limit-one-server/atomic-shared-count`
under concurrency, whatever its docs say.

**Maps to.** `identity-limit-one-server/atomic-shared-count`.

## Key expiry that is missing or shorter than the refill

**What the code does.**
- Bucket4j's Redis proxy managers default to
  `ExpirationAfterWriteStrategy.none()`, so keys never expire unless
  configured
  ([AbstractRedisProxyManagerBuilder.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-redis/bucket4j-redis-common/src/main/java/io/github/bucket4j/redis/AbstractRedisProxyManagerBuilder.java#L50-L58)).
- rate-limiter-flexible treats `duration: 0` as "never expires"
  ([RateLimiterAbstract.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterAbstract.js#L5-L10)).
- Traefik sets the bucket TTL to 2 seconds for rates of at least 1 per
  second, else `1 + 1/rate` seconds, ignoring burst
  ([rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L92-L101)).
- Spring Cloud Gateway uses `floor(2 * capacity / rate)` seconds and writes
  state only when that TTL is above zero
  ([request_rate_limiter.lua at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/resources/META-INF/scripts/request_rate_limiter.lua#L11-L25)).
  Inference: a configuration whose capacity divided by rate is below 0.5
  never stores state, so every request is allowed.
- envoyproxy/ratelimit sets the TTL to the window plus up to 300 seconds of
  random jitter ([settings.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/settings/settings.go#L112)).
- Rails' Redis cache store sets expiry only on creation, with `EXPIRE NX` on
  Redis 7 and a separate `EXPIRE` after reading `TTL` on older Redis
  ([redis_cache_store.rb at v8.1.4.1](https://github.com/rails/rails/blob/v8.1.4.1/activesupport/lib/active_support/cache/redis_cache_store.rb#L456-L488)).

**What goes wrong.**
- Bucket4j issue [#558](https://github.com/bucket4j/bucket4j/issues/558)
  (2025-12): the maintainer confirmed there is no default TTL for
  distributed buckets.
- Bucket4j PR [#644](https://github.com/bucket4j/bucket4j/pull/644) (merged
  2026-10-26, released in 8.22.0 on 2026-11-03): the refill-based expiry
  truncated fractional milliseconds, so a bucket that needed 1,999,999 ns to
  refill got a 1 ms TTL and expired before its token was restored.
- Traefik issue [#13957](https://github.com/traefik/traefik/issues/13957)
  (opened 2026-09-24, open, acknowledged by a maintainer): because the TTL
  ignores burst, idle buckets expire before they refill and come back full.
- Kong issue [#14995](https://github.com/Kong/kong/issues/14995) (opened
  2026-09-10, open): the expiry adds seconds to a millisecond timestamp, so
  Redis TTLs are wrong when `sync_rate` is above zero
  ([policies/init.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua#L393)).
- Unconfirmed: Upstash's cachedFixedWindow script compares `r == incrementBy`
  without `tonumber`, while fixedWindow converts it. Redis passes ARGV as
  strings, so the `PEXPIRE` may never run. Not reproduced and no issue found
  ([lua-scripts/single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts#L219)).

**Prior for the kit.** Every key expires, and its TTL is at least the time to
refill from empty to full, computed with a ceiling and never zero. An expiry
shorter than the refill is a bypass: the bucket returns full.

**Maps to.** `distributed-limit/keys-expire`.

## Local state bounded by eviction that resets callers

**What the code does.**
- Envoy's local limiter keeps a bucket per value of a wildcard descriptor in
  an LRU list capped by `max_dynamic_descriptors`, default 20 per descriptor;
  overflow evicts the least recently used bucket
  ([local_ratelimit_impl.cc at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/extensions/filters/common/local_ratelimit/local_ratelimit_impl.cc#L358-L390);
  [local_rate_limit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/local_ratelimit/v3/local_rate_limit.proto#L184-L192)).
  Inference: an evicted key returns with a full bucket.
- Traefik caps its in-memory map at 65,536 sources and on overflow evicts
  the entry closest to expiry
  ([rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L22);
  [ttlmap.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/ttlmap/ttlmap.go#L98-L99)).
- nginx frees one or two idle zero-excess entries before each allocation; if
  allocation still fails it frees the oldest entry by force; if that fails it
  logs "could not allocate node" and rejects the request with the configured
  reject status (503 by default)
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L488-L504)).
- HAProxy flushes a few of the oldest entries when a stick table is full; with
  `nopurge` it refuses new entries. Inference from `stksess_new` returning
  NULL: an untracked request does not match the rate rule, so it passes
  ([stick_table.c at v3.5-dev12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/src/stick_table.c#L450-L470)).
- Sentinel's hot-parameter limiter keeps an LRU map per rule of
  `min(4000 * durationInSec, 200000)` entries
  ([ParameterMetric.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-extension/sentinel-parameter-flow-control/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/param/ParameterMetric.java#L38-L40)).
- ASP.NET Core keeps one limiter per partition key in a dictionary with no
  cap; a 100 ms heartbeat removes partitions idle for more than 10 seconds,
  and a partition counts as idle only once it is back to full permits
  ([DefaultPartitionedRateLimiter.cs at v10.0.15](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/DefaultPartitionedRateLimiter.cs#L16-L19)).
  Microsoft's docs warn that partitioning on client IP or other user input
  can exhaust memory
  ([Microsoft Learn, rate limiting middleware, ms.date 2026-10-27](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0)).

**What goes wrong.**
- @nestjs/throttler
  [v6.7.0](https://github.com/nestjs/throttler/releases/tag/v6.7.0)
  (2026-09-17): before this release the storage never removed records, so
  every distinct tracker grew the map for the life of the process.
- Traefik issue [#13704](https://github.com/traefik/traefik/issues/13704)
  (opened 2026-08-17, open): expired buckets are not reclaimed until the map
  is full.
- Upstash's `ephemeralCache` is a `Map` with no size cap, cleaned only when
  an entry is read after expiry
  ([cache.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/cache.ts#L1-L55)).

**Prior for the kit.** Every in-process or edge map of keys has a bound, and
the design says what happens at the bound: evicting a key resets that caller
(fail open for that key), refusing a new key rejects or admits it. A limit
whose key space the caller controls (IP, unverified header) is sized for an
attacker who sprays keys.

**Maps to.** `many-keys`, `identity-limit-one-server/key-from-verified-identity`.

## Per-process counts by default

**What the code does.**
- In-process by default: express-rate-limit's MemoryStore, whose docs say it
  does not synchronize across instances
  ([stores.mdx at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/docs/reference/stores.mdx#L6-L24));
  slowapi, which falls back to `memory://` silently
  ([extension.py at v0.1.10](https://github.com/laurentS/slowapi/blob/v0.1.10/slowapi/extension.py#L244));
  Flask-Limiter, which falls back to `memory://` with a warning
  ([_extension.py at 4.1.1](https://github.com/alisaifee/flask-limiter/blob/4.1.1/flask_limiter/_extension.py#L360-L370));
  Kong, whose default policy is `local`
  ([schema.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/schema.lua#L49-L70));
  Traefik without `redis`, which the docs say works only per instance
  ([ratelimit.md at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/docs/content/reference/routing-configuration/http/middlewares/ratelimit.md#L199)).
- Always in-process: ASP.NET Core, whose docs say the effective limit is the
  configured limit times the number of instances; Resilience4j, Guava and
  golang.org/x/time/rate; @nestjs/throttler's built-in storage.
- Shared within a host only: Envoy's local bucket is shared across worker
  threads of one process, and `local_cluster_rate_limit` divides the limit
  across the local cluster's members
  ([local_rate_limit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/local_ratelimit/v3/local_rate_limit.proto#L105-L130));
  nginx shares one zone across workers on one host; rate-limiter-flexible's
  cluster limiter sends every call to the master process over IPC.
- Rails `rate_limit` uses the app's cache store, so it is shared only when
  the cache store is; the development template uses the memory store
  ([production.rb.tt at v8.1.4.1](https://github.com/rails/rails/blob/v8.1.4.1/railties/lib/rails/generators/rails/app/templates/config/environments/production.rb.tt#L61-L62)).

**What goes wrong.**
- rack-attack's README calls in-memory stores "mostly ineffective" because
  each Ruby process keeps its own state
  ([README at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/README.md)).
- ASP.NET Core issue [#41861](https://github.com/dotnet/aspnetcore/issues/41861)
  (opened 2022-05-26, open, 48 reactions) asks for a Redis-backed limiter;
  #65792 (opened 2026-03-16) proposes one.
- Envoy PR [#46702](https://github.com/envoyproxy/envoy/pull/46702) (merged
  2026-11-02): with `local_cluster_rate_limit`, each request was charged its
  cost times the cluster membership, and when that exceeded `max_tokens`
  every request was rejected.

**Prior for the kit.** An audit checks where the library's state lives, not
only that a limiter is configured. A memory store under several workers or
pods misses `identity-limit-one-server/atomic-shared-count`, and the
effective limit is the configured one times the process count.

**Maps to.** `identity-limit-one-server/atomic-shared-count`, `kubernetes`,
`serverless-functions`.

## Cross-node sync that overwrites or lags

**What the code does.**
- HAProxy peers synchronize stick tables in a multi-master fashion, and the
  docs say pushed values overwrite remote ones "without aggregation", so two
  nodes do not sum their counts
  ([configuration.txt at v3.5-dev12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/doc/configuration.txt#L33420-L33435)).
- @upstash/ratelimit in multi-region mode sends each request to every
  region, takes the first answer, and reconciles the others asynchronously
  inside the returned `pending` promise; its docs say multi-region setups
  cannot guarantee strict enforcement
  ([multi.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/multi.ts#L230-L328);
  [features.md at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/skills/features.md#L116)).
  The docs also say the promise must be passed to the platform's `waitUntil`
  or the sync may be lost.
- Kong with `sync_rate` above zero caches Redis counts per worker and flushes
  deltas on a timer
  ([policies/init.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua#L177-L205)).
  The rate-limiting-advanced docs give a worst case of about 1,100 requests
  admitted against a limit of 1,000 and say only `sync_rate` 0 is exact
  ([Kong docs, window types, no date verifiable](https://developer.konghq.com/gateway/rate-limiting/window-types/)).
- envoyproxy/ratelimit's Memcache backend increments in a goroutine after
  the read, and the README says a client can briefly exceed its quota
  ([cache_impl.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/memcached/cache_impl.go#L161-L162)).

**What goes wrong.**
- Kong PR [#12003](https://github.com/Kong/kong/pull/12003) (merged
  2023-11-17): all instances synced with the first configuration seen.
- Kong issue [#15018](https://github.com/Kong/kong/issues/15018) (opened
  2026-09-24): `sync_rate` is not bounded by the period, so a sync interval
  longer than the window lets a whole window pass unsynchronized.

**Prior for the kit.** Any design that counts locally and syncs later states
its overshoot as a number (instances times the unsynced share), and a sync
that overwrites instead of summing is not a shared limit at all. HAProxy
peers suit failover of one active node, not active-active counting.

**Maps to.** `multi-region`, `hot-key`, `ip-limit-at-the-edge` (edge limits
are approximate).

## Client IP from forwarded headers

**What the code does.**
- express-rate-limit's default key generator runs validations and keys on
  `req.ip`. `ERR_ERL_PERMISSIVE_TRUST_PROXY` fires when Express's
  `trust proxy` is `true`, which the message says lets anyone bypass IP
  limits; `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` fires when the header arrives
  but no proxy is trusted. Each validation logs once and never blocks
  ([validations.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/validations.ts#L111-L140)).
- Traefik's default source is the remote address. `ipStrategy.depth` counts
  from the right of `X-Forwarded-For`; a depth larger than the list gives an
  empty IP. The docs warn that `excludedIPs` is not about exempting an IP
  from the limiter, and that it is ignored when `depth` is set
  ([ratelimit.md at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/docs/content/reference/routing-configuration/http/middlewares/ratelimit.md#L215-L266)).
- Kong falls back to the client IP when the consumer or credential is
  missing; the IP comes from nginx's realip settings (`trusted_ips`,
  `real_ip_header`, `real_ip_recursive`)
  ([handler.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/handler.lua#L60-L86);
  [pdk/client.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/pdk/client.lua#L70-L96)).
- rack-attack's examples use `req.ip` from Rack. Rack 3.2.6 trusts every
  private range as a proxy, prefers the `Forwarded` header over
  `X-Forwarded-For`, returns the rightmost untrusted address, and returns the
  leftmost forwarded address when every address is trusted
  ([rack request.rb at v3.2.6, 2026-04-01](https://github.com/rack/rack/blob/v3.2.6/lib/rack/request.rb#L419-L441)).
  Inference: behind a proxy that appends `X-Forwarded-For` but passes a
  client's `Forwarded` header through, the client chooses its key.
- Rails `rate_limit` keys on `request.remote_ip`, which trusts private and
  link-local ranges, returns the first untrusted address from the right and
  raises on a `Client-Ip` that disagrees with `X-Forwarded-For`
  ([remote_ip.rb at v8.1.4.1](https://github.com/rails/rails/blob/v8.1.4.1/actionpack/lib/action_dispatch/middleware/remote_ip.rb#L138-L171)).
- slowapi's `get_ipaddr` returns the raw `X-Forwarded-For` value, unparsed,
  so the client's own header is the key
  ([util.py at v0.1.10](https://github.com/laurentS/slowapi/blob/v0.1.10/slowapi/util.py#L4-L27)).
- ASP.NET Core's samples key on `Connection.RemoteIpAddress`, which reflects
  a proxy only when the forwarded headers middleware runs. Its defaults
  process no headers (`ForwardedHeaders` is None), use a forward limit of 1
  and trust only loopback
  ([ForwardedHeadersOptions.cs at v10.0.15](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/HttpOverrides/src/ForwardedHeadersOptions.cs#L76-L100)).
  Inference: behind a proxy on another address, every client shares the
  proxy's partition until the proxy is listed.

**What goes wrong.**
- express-rate-limit issue
  [#234](https://github.com/express-rate-limit/express-rate-limit/issues/234)
  (opened 2021-05-11): Azure Application Gateway sends `IP:port` in
  `X-Forwarded-For`, and the changing source port gave each request a new key.
- rack-attack issue [#145](https://github.com/rack/rack-attack/issues/145)
  (opened 2015-11-04, 6 reactions): behind a load balancer `req.ip` was the
  balancer; the workaround reads Rails' `action_dispatch.remote_ip`, which
  Mastodon's initializer does.
- The NestJS docs warn that with Fastify 5.12.1 or later a numeric
  `trustProxy` trusts no proxy, so all clients collapse into one counter
  ([rate-limiting.md, commit 2026-10-27](https://github.com/nestjs/docs.nestjs.com/blob/master/content/security/rate-limiting.md)).
- Spring Cloud Gateway advisory
  [GHSA-6j2q-c73v-97c5](https://github.com/advisories/GHSA-6j2q-c73v-97c5)
  (CVE-2025-41235, 2025-05-30): forwarded headers were accepted from
  untrusted proxies. Not limiter code, but it changes any key built from
  those headers.

**Prior for the kit.** The library default is rarely right for the
deployment: some trust nothing (one key for everyone), some trust every
private range or the raw header (a key per forged value). The audit reads the
proxy-trust setting of the framework, not only the limiter, and checks the
parse for ports and brackets. Library validations that only log do not meet
the must-have.

**Maps to.** `ip-limit-at-the-edge/client-ip-from-trusted-hop`.

## A missing key that shares or skips the limit

**What the code does.**
- nginx does not limit a request whose key is empty
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L232-L240)).
- Flask-Limiter's and slowapi's `get_remote_address` return "127.0.0.1" when
  the address is missing, so every such client shares one bucket
  ([util.py at Flask-Limiter 4.1.1](https://github.com/alisaifee/flask-limiter/blob/4.1.1/flask_limiter/util.py#L9-L14)).
- Spring Cloud Gateway's `denyEmptyKey` defaults to true and answers 403;
  its default key resolver is the principal name, so unauthenticated
  requests are denied by default
  ([RequestRateLimiterGatewayFilterFactory.java at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/factory/RequestRateLimiterGatewayFilterFactory.java#L51-L63)).
- Traefik's IP strategy yields an empty source when `depth` exceeds the list
  (previous section).
- rack-attack 6.8.0's changelog: "don't fail if request.ip is missing"
  ([CHANGELOG.md at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/CHANGELOG.md)).

**What goes wrong.** The same missing value is skipped by one limiter,
pooled into a shared bucket by another and rejected by a third, and none of
these is visible from the route code (inference from the code above).

**Prior for the kit.** The design states what a request with no key gets:
rejected, or counted under one explicit shared key with its own limit. It
never silently skips the limit.

**Maps to.** new: `empty-key-decided` (common check).

## IPv6 grouping and IPv4-mapped addresses

**What the code does.**
- express-rate-limit 8.0.0 (2025-07-15) added `ipv6Subnet`, default 56, and
  the `ipKeyGenerator` helper, and a validation that inspects the source of a
  custom key generator for `req.ip` used without the helper
  ([release v8.0.0](https://github.com/express-rate-limit/express-rate-limit/releases/tag/v8.0.0);
  [rate-limit.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/rate-limit.ts#L264)).
- @nestjs/throttler 6.7.0 (2026-09-17) masks IPv6 trackers to /64 by
  default; the release notes say a client could otherwise rotate addresses
  in its own subnet and never share a counter. IPv4-mapped addresses are left
  as they are
  ([ip.ts at v6.7.1](https://github.com/nestjs/throttler/blob/v6.7.1/src/ip.ts#L119-L131)).
- The other included limiters key on the full address the caller supplies
  (inference: no prefix grouping found in their key code).

**What goes wrong.**
- Advisory
  [GHSA-46wh-pxpv-q5gq](https://github.com/express-rate-limit/express-rate-limit/security/advisories/GHSA-46wh-pxpv-q5gq)
  (CVE-2026-30827, high, 2026-03-05): on dual-stack servers the /56 mask was
  applied to IPv4-mapped addresses (`::ffff:a.b.c.d`), which put every IPv4
  client into one bucket. Versions 8.0.0 to 8.2.1 were affected; 8.2.2 and
  8.3.0 fixed it, and 8.6.2 moved detection to a bit check so that an address
  such as `2001:db8::1.2.3.4` is no longer taken for IPv4
  ([ip-key-generator.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/ip-key-generator.ts#L24-L58)).

**Prior for the kit.** Before any prefix mask, an IPv4-mapped IPv6 address is
converted to its IPv4 form and keyed as IPv4. Only native IPv6 is grouped by
/64 (and /56 for the looser limit). The one advisory in this area came from
adding IPv6 grouping without this step.

**Maps to.** `ip-limit-at-the-edge/ipv6-grouped-by-64`,
`ip-limit-at-the-edge/ipv6-coarse-prefix-limit`, new:
`ip-limit-at-the-edge/ipv4-mapped-normalized`.

## Rejection status codes other than 429

**What the code does.**
- 503 by default: nginx `limit_req`
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L823-L824))
  and the ASP.NET Core middleware's `RejectionStatusCode`, still 503 at
  v11.0.0
  ([RateLimiterOptions.cs at v10.0.15](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/RateLimiting/src/RateLimiterOptions.cs#L35-L41)).
- 403 by default: HAProxy's `http-request deny` without `deny_status`
  ([configuration.txt at v3.5-dev12](https://github.com/haproxy/haproxy/blob/v3.5-dev12/doc/configuration.txt#L16430-L16446)),
  rack-attack's blocklist, and Spring Cloud Gateway's empty-key denial.
- 500 on a limiter error: Envoy's `status_on_error`, Traefik with Redis,
  Kong with `fault_tolerant` off, express-rate-limit with its default store
  error handling.
- gRPC: Envoy answers UNAVAILABLE unless `rate_limited_as_resource_exhausted`
  is set
  ([rate_limit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/ratelimit/v3/rate_limit.proto#L115-L121)).
- 429 by default: Envoy local and global, Traefik, Kong, express-rate-limit,
  rack-attack throttles, Rails (`TooManyRequests` since commit 73ecd0c,
  2025-09-02), Flask-Limiter, slowapi, @nestjs/throttler, Spring Cloud
  Gateway, and Sentinel's Spring MVC adapter.

**What goes wrong.** An ASP.NET Core app that adds the middleware without
setting the status tells clients the service is down (503), the same mistake
the kit already names for nginx.

**Prior for the kit.** The common check's list of defaults to check grows by
two: ASP.NET Core (503) and HAProxy deny (403).

**Maps to.** `rejection-response`.

## Rate limit headers off by default or on an old draft

**What the code does.**
- Envoy emits `X-RateLimit-*` per draft-polli-ratelimit-headers-03, off by
  default
  ([common ratelimit.proto at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/common/ratelimit/v3/ratelimit.proto#L23-L35)).
  `Retry-After` was added to the global filter in PR #46289 (2026-08-16).
- express-rate-limit defaults to legacy `X-RateLimit-*` headers on and
  standard headers off; it supports draft-6, draft-7 and draft-8 shapes. The
  draft-8 policy sets `pk` to the base64 of the first 12 hex characters of
  the SHA-256 of the key
  ([headers.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/headers.ts#L86-L158);
  [rate-limit.ts at v8.7.4](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/rate-limit.ts#L201-L211)).
- Kong emits `RateLimit-Limit`, `-Remaining` and `-Reset` for the most
  constrained window, `X-RateLimit-*-<Period>` headers and `Retry-After`,
  and names no draft revision
  ([handler.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/handler.lua#L28-L49)).
- @nestjs/throttler emits `X-RateLimit-*` on allowed requests and only
  `Retry-After` on a rejection; a code comment cites draft-polli-00
  ([throttler.guard.ts at v6.7.1](https://github.com/nestjs/throttler/blob/v6.7.1/src/throttler.guard.ts#L30)).
- Spring Cloud Gateway emits its own `X-RateLimit-Remaining`,
  `-Replenish-Rate`, `-Burst-Capacity` and `-Requested-Tokens`, with no
  `Retry-After`
  ([RedisRateLimiter.java at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/ratelimit/RedisRateLimiter.java#L72-L111)).
- No headers by default: Traefik (only `Retry-After` and `X-Retry-In` when
  the wait is too long), nginx, HAProxy, Rails, ASP.NET Core (the
  `RetryAfter` metadata must be copied by user code), Flask-Limiter (headers
  off; when on, `X-RateLimit-*`), and rack-attack, whose `Retry-After` is off
  unless `throttled_response_retry_after_header` is set
  ([configuration.rb at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/configuration.rb#L8-L20)).

**What goes wrong.**
- Traefik issue [#6113](https://github.com/traefik/traefik/issues/6113)
  (opened 2019-12-30, open) asks for the RateLimit headers draft.
- .NET issue [#131175](https://github.com/dotnet/runtime/issues/131175)
  (opened 2023-11-27, 21 reactions): the sliding window limiter returned no
  `RetryAfter` metadata although the docs said it did; fixed for 11.0 by PR
  #131225 (merged 2026-08-14).
- Inference: express-rate-limit's draft-8 `pk` is an unsalted hash truncated
  to 48 bits. For an IPv4 key, all 2^32 addresses can be hashed and matched,
  so the header reveals the IP the server keyed on.

**Prior for the kit.** No library emits the current draft by default, and
several emit no `Retry-After` on a rejection. A partition key in the headers
is an opaque per-policy value, not a hash of the raw key: a hash of a small
key space is reversible.

**Maps to.** `rejection-response`.

## Window alignment: epoch, first hit or creation

**What the code does.**
- Aligned to the epoch or the calendar: envoyproxy/ratelimit (window start
  `(now / divider) * divider`, with MONTH as 30 days unless
  `USE_CALENDAR_MONTH_RATE_LIMIT` is set, added 2026-08-19)
  ([cache_key.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/cache_key.go#L94-L102);
  [utilities.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/utils/utilities.go#L21-L41));
  rack-attack (key `prefix:(now/period):discriminator`)
  ([cache.rb at v6.8.0](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/cache.rb#L69-L74));
  Kong (UTC calendar starts, with a 30-day month TTL)
  ([timestamp.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/tools/timestamp.lua#L46-L66);
  [expiration.lua at 3.9.4](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/expiration.lua#L1-L8));
  Upstash (`floor(Date.now() / window)`).
- Starting at the key's first hit: express-rate-limit's MemoryStore,
  rate-limiter-flexible, `limits`' Redis fixed window, Rails `rate_limit`.
- Starting at the limiter's creation: Resilience4j cycles count from the
  limiter's start time and unused permits do not carry over
  ([AtomicRateLimiter.java at v2.4.0](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/internal/AtomicRateLimiter.java#L228-L252)).
- Sentinel's default per-second check is a sliding window of only two
  buckets
  ([SampleCountProperty.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/node/SampleCountProperty.java#L39)).

**What goes wrong.**
- rack-attack PR [#578](https://github.com/rack/rack-attack/pull/578)
  (opened 2022-03-21, open, 8 reactions): all clients reset at the same
  instant, so abusive traffic arrives at the top of each minute; the PR
  proposes a per-key offset.
- Rails issue [#54178](https://github.com/rails/rails/issues/54178) (opened
  2025-01-09): with `to: 10`, 16 calls fit across a window boundary.
- Resilience4j issue
  [#1356](https://github.com/resilience4j/resilience4j/issues/1356) (opened
  2021-02-26): the maintainer explained that cycles are anchored to creation,
  so up to twice the limit can pass inside a remote API's one-second window.
- Sentinel issue [#2859](https://github.com/alibaba/Sentinel/issues/2859)
  (opened 2022-08-31, open): two buckets still let a one-second span exceed
  the threshold.
- envoyproxy/ratelimit issue
  [#32](https://github.com/envoyproxy/ratelimit/issues/32) (opened
  2018-01-15, open, 9 reactions) asks for rolling windows.

**Prior for the kit.** A fixed window allows up to twice its limit across a
boundary whichever way it is aligned, and epoch alignment adds synchronized
resets. Gateway "month" windows are 30-day spans unless configured, so they
are never the billing period.

**Maps to.** `ip-limit-at-the-edge` (the `window-edge` scene),
`synchronized-retries`, `quota-ledger/period-rule`.

## Weighted cost that is ignored or mis-charged

**What the code does.**
- Fixed at one per request: Traefik logs and ignores any amount other than 1
  ([rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L140-L142));
  Rails `rate_limit`; the ASP.NET Core middleware, which always acquires one
  permit; express-rate-limit (issue
  [#309](https://github.com/express-rate-limit/express-rate-limit/issues/309),
  opened 2022-07-09, open).
- Supported: Envoy descriptors with a cost, Spring Cloud Gateway's
  `requestedTokens` (its docs build a limit of one per minute from a cost of
  60), Bucket4j, rate-limiter-flexible's `consume(key, points)`, `limits`'
  integer `cost`, Upstash's `rate`, golang.org/x/time/rate's `AllowN`.
- Guava grants a request of any size at once on an idle limiter and makes the
  next caller wait for it ("pay for the previous request")
  ([RateLimiter.java at v33.8.0](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/RateLimiter.java#L84-L90);
  [SmoothRateLimiter.java at v33.8.0](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/SmoothRateLimiter.java#L357-L369)).
- golang.org/x/time/rate's `WaitN` fails at once when `n` exceeds the burst
  ([rate.go at v0.16.0](https://github.com/golang/time/blob/v0.16.0/rate/rate.go#L253-L296)).

**What goes wrong.**
- Resilience4j issue
  [#2546](https://github.com/resilience4j/resilience4j/issues/2546) (opened
  2026-10-11, open): `@RateLimiter(permits = N)` is ignored by the Spring 6
  aspect, so every call costs one.
- golang/go [#80698](https://github.com/golang/go/issues/80698) (opened
  2026-08-03, closed 2026-08-04): `WaitN(ctx, 5)` failed with burst 1, which
  surprised the reporter because burst is the bucket's capacity.
- Upstash PR #161 (rejected weighted requests still counted; see "Rejected
  requests that still consume").

**Prior for the kit.** Check that the cost reaches the limiter: annotations
and middleware often charge one regardless. A cost larger than the capacity
is rejected with a clear error, never admitted on credit, except where the
step uses debt on purpose (`llm-token-budget`), which is Guava's behavior.

**Maps to.** `identity-limit-one-server/cost-per-route`,
`llm-token-budget/admit-above-zero`.

## Concurrency limits and leases

**What the code does.**
- ASP.NET Core's `ConcurrencyLimiter` returns permits when the lease is
  disposed, and the middleware holds the lease across the whole downstream
  pipeline
  ([ConcurrencyLimiter.cs at v10.0.15](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/ConcurrencyLimiter.cs#L229-L290);
  [RateLimitingMiddleware.cs at v10.0.15](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/RateLimiting/src/RateLimitingMiddleware.cs#L93-L110)).
  The docs say that in a chained limiter, time-based leases do not return
  their permit when a later limiter rejects
  ([Microsoft Learn, ms.date 2026-10-27](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0)).
- Sentinel's cluster mode has lease-like fields: a client may hold a token
  for `resourceTimeout` (2,000 ms), and the server drops tokens of a client
  offline for `clientOfflineTime` (2,000 ms)
  ([ClusterFlowConfig.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/ClusterFlowConfig.java#L54-L74)).
- In-flight limits are separate components in nginx (`limit_conn`) and
  Traefik (`InFlightReq`).
- None: Upstash (issue
  [#71](https://github.com/upstash/ratelimit-js/issues/71), opened
  2023-11-20, closed), express-rate-limit, rate-limiter-flexible (it has
  `reward` and `penalty`, not a release), Resilience4j (its
  `drainPermissionsOnResult` zeroes the cycle's permits after a result such
  as an upstream 429).

**What goes wrong.** The only distributed in-flight limit among the included
repos with an expiry is Sentinel's token server. In-process concurrency
limiters need no expiry because a crashed process releases everything, which
is why the libraries do not offer one; a Redis-based slot needs the lease the
kit specifies (inference from the code surveyed).

**Prior for the kit.** No popular library provides a shared per-caller
concurrency limit with leases, so `llm-token-budget` builds its own, and an
audit of a design that uses an in-process concurrency limiter across several
instances reports `llm-token-budget/concurrency-per-caller` as per-instance
only.

**Maps to.** `llm-token-budget/concurrency-per-caller`,
`llm-token-budget/slots-are-leases`, `expensive-endpoints`.

## Floating point and integer overflow in token math

**What the code does.**
- Floating point: golang.org/x/time/rate (`float64` tokens), Envoy (a
  `double` timestamp per bucket), Guava (`double` permits), the Spring Cloud
  Gateway and Traefik Lua scripts, and the .NET token bucket (`double`
  token count)
  ([rate.go at v0.16.0](https://github.com/golang/time/blob/v0.16.0/rate/rate.go#L57-L66);
  [token_bucket_impl.h at v1.40.2](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/common/common/token_bucket_impl.h#L56-L81);
  [TokenBucketRateLimiter.cs at v10.0.15](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/TokenBucketRateLimiter.cs#L16-L31)).
- Integer fixed point: nginx stores excess in thousandths of a request
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L25-L27)),
  the same unit the kit uses. Bucket4j uses 64-bit longs with a rounding
  carry, and falls back to `double` when the long multiplication would
  overflow, although its README says it never uses floats
  ([BucketState64BitsInteger.java at 8.22.0](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/BucketState64BitsInteger.java#L454-L512)).
  HAProxy uses 32-bit counters per period.
- Redis embeds Lua 5.1, whose only number type is a double; a number
  returned from a script is converted to an integer by dropping the decimal
  part
  ([Redis docs, Lua API reference, no date verifiable](https://redis.io/docs/latest/develop/programmability/lua-api/);
  [Lua 5.1 reference manual, section 2.2, no date verifiable](https://www.lua.org/manual/5.1/manual.html)).

**What goes wrong.**
- golang/go [#71154](https://github.com/golang/go/issues/71154) (opened
  2025-01-07, fixed 2025-01-08): a large float-to-int conversion in
  `durationFromTokens` was implementation-defined.
- .NET PR [#130027](https://github.com/dotnet/runtime/pull/130027) (opened
  2026-06-30, open): a replenishment period below one millisecond truncates
  to a zero-millisecond timer that fires once, after which replenishment
  stops.
- .NET PR [#124498](https://github.com/dotnet/runtime/pull/124498) (merged
  2026-03-26) fixed `AttemptAcquire(0)` with fractional tokens.
- Upstash's token bucket refills in whole intervals, but its JSDoc describes
  a smooth refill (an interval of 10 seconds and a refill of 5 described as
  one token every 2 seconds); the code adds 5 at once every 10 seconds
  ([single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/single.ts#L408-L428);
  [lua-scripts/single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts#L162-L165)).
- Bucket4j #410 (see "Read, decide and write that are not one step"): the
  maintainer kept the math out of Lua for lack of 64-bit integers.

**Prior for the kit.** Integer thousandths are the right unit, but in Lua
they are integers only while every intermediate value stays below 2^53. The
elapsed time is clamped to the full refill time before it is multiplied, and
a limit whose capacity in thousandths times its period in milliseconds
reaches 2^53 is rejected when it is configured (or the refill is computed as
whole periods plus a remainder).

**Maps to.** new: `distributed-limit/lua-safe-integer-range`; see
"Contradictions with the SPEC".

## Log-only modes that change enforcement

**What the code does.**
- nginx `limit_req_dry_run` (since 1.17.1) accounts for requests and never
  rejects; `$limit_req_status` reports `REJECTED_DRY_RUN`
  ([ngx_http_limit_req_module.c at release-1.31.8](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L276-L285)).
- envoyproxy/ratelimit has a per-rule `shadow_mode` and a global
  `SHADOW_MODE`, which turn an over-limit answer into OK while statistics
  still count it
  ([service/ratelimit.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/service/ratelimit.go#L336-L339)).
- Envoy's local limiter supports shadow-mode descriptors.

**What goes wrong.**
- Envoy PR [#46390](https://github.com/envoyproxy/envoy/pull/46390) (merged
  2026-08-24): a shadow-mode descriptor that ran out of tokens stopped
  evaluation, so the enforced descriptors and the default bucket that matched
  the same request were never checked. A rule meant to change nothing turned
  enforcement off.

**Prior for the kit.** A log-only limit is evaluated alongside enforced
limits and never short-circuits them. The rollout test sends traffic that a
log-only limit and an enforced limit both match, and checks that the
enforced one still rejects.

**Maps to.** `log-only-rollout`.

## Local block caches in front of the store

**What the code does.**
- @upstash/ratelimit's `ephemeralCache` is on by default: once an identifier
  is limited, later calls in the same instance return `reason: "cacheBlock"`
  without contacting Redis until the reset time
  ([cache.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/cache.ts#L1-L55)).
- rate-limiter-flexible's `inMemoryBlockOnConsumed` and
  `inMemoryBlockDuration` block a key in process memory once it reaches a
  threshold
  ([RateLimiterStoreAbstract.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterStoreAbstract.js#L50-L80)).
- envoyproxy/ratelimit's optional local cache holds only keys already over
  the limit, with a TTL equal to the window; it is off by default
  ([base_limiter.go at 3dfe2f9](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/base_limiter.go#L94-L100)).

**What goes wrong.** Upstash PR
[#167](https://github.com/upstash/ratelimit-js/pull/167) (opened 2026-10-23,
open): the multi-region limiter ignores `ephemeralCache: false`, so it cannot
be turned off there.

**Prior for the kit.** A local block is keyed exactly like the store key and
expires at the limit's reset; the libraries above follow that rule, and it is
the rule the kit already records.

**Maps to.** the `local-block-cache-expires` rule in the coverage map entry
`outbound-third-party`, `high-request-rate`.

## Keys shared by limits that should be separate

**What the code does.**
- Traefik scopes keys as `<middleware>:<source>` since PR
  [#11753](https://github.com/traefik/traefik/pull/11753) (2025-05-23);
  before it, two RateLimit middlewares shared one bucket per source
  ([rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L144-L150)).
- Rails keys as `rate-limit:scope:name:by`. Several limits on one controller
  shared a key until `name:` was added (commit c0807dc, 2024-09-17, issue
  #52957), and controllers shared keys until the controller path was added
  (commit 9c41f58, 2024-09-21)
  ([rate_limiting.rb history at v8.1.4.1](https://github.com/rails/rails/commits/v8.1.4.1/actionpack/lib/action_controller/metal/rate_limiting.rb)).
- Spring Cloud Gateway keys as `{routeId.id}`; issue
  [#2288](https://github.com/spring-cloud/spring-cloud-gateway/issues/2288)
  (opened 2021-07-07) reported routes sharing a key.

**What goes wrong.** In each case two limits with different numbers counted
into one key, so the stricter limit drained the looser one's budget.

**Prior for the kit.** Every key carries the name of the limit (route or
policy) as well as the caller, not only the service name.

**Maps to.** `distributed-limit/service-scoped-keys`, new:
`distributed-limit/limit-scoped-keys`.

## Inbound limiters that wait instead of rejecting

**What the code does.**
- Resilience4j's default `timeoutDuration` is 5 seconds: a caller blocks up
  to 5 seconds for a permit
  ([RateLimiterConfig.java at v2.4.0](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/RateLimiterConfig.java#L152-L156)).
- Guava's `acquire` sleeps the caller; `tryAcquire` with a timeout reserves
  and sleeps uninterruptibly when the wait fits
  ([RateLimiter.java at v33.8.0](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/RateLimiter.java#L411-L428)).
- Traefik holds a request up to `maxDelay` (half the token interval, or 500
  ms for rates below one per second) before forwarding it
  ([rate_limiter.go at v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go#L74-L90)).
- nginx delays requests within `burst` unless `nodelay` is set.
- rate-limiter-flexible's `RateLimiterQueue` defaults to a maximum queue of
  4,294,967,295 entries
  ([RateLimiterQueue.js at v11.4.1](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterQueue.js#L2-L24)).
- Sentinel's throttling controller sleeps the caller up to
  `maxQueueingTimeMs`
  ([ThrottlingController.java at 1.8.10](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/controller/ThrottlingController.java#L70-L137)).
- ASP.NET Core's `QueueLimit` defaults to 0 (reject at once)
  ([FixedWindowRateLimiterOptions.cs at v10.0.15](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/FixedWindowRateLimiterOptions.cs#L38-L44)).

**What goes wrong.**
- Resilience4j issue
  [#2489](https://github.com/resilience4j/resilience4j/issues/2489) (opened
  2026-06-30, open): after lowering the limit below the available permits,
  the semaphore limiter computes a negative release, the scheduled refill
  task throws, and the JDK cancels it, so the limiter never refills again.
- Inference: a waiting limiter on the server side holds a worker or
  connection for each waiting request, which is the cost the kit's edge step
  exists to avoid.

**Prior for the kit.** On inbound traffic the limiter rejects at once with
`Retry-After`, and the client waits. Waiting belongs to outbound shaping,
where the queue has a bound and a deadline. Many JVM and Node libraries
default to waiting, so an audit checks the timeout or queue setting.

**Maps to.** `outbound-third-party`, `load-shedding`, new:
`inbound-limit-rejects-not-waits` (common check).

## Lua scripts tied to one Redis flavor

**What the code does.**
- Since v2.1.0 every @upstash/ratelimit script starts with
  `#!lua flags=allow-key-locking`
  ([lua-scripts/single.ts at v2.2.1](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts)).
- Spring Cloud Gateway calls `redis.replicate_commands()`, which Redis docs
  list as available until 7.0, and uses a hash tag so its two keys share a
  cluster slot
  ([RedisRateLimiter.java at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/ratelimit/RedisRateLimiter.java#L160-L170)).
- `limits` puts its sliding window keys under one hash tag so that its
  `RENAME` stays in one slot
  ([redis.py at 5.8.0](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/redis.py#L146-L168)).

**What goes wrong.** Upstash issue
[#162](https://github.com/upstash/ratelimit-js/issues/162) (opened
2026-09-29, open): open-source Redis and Valkey reject the flag, so every
call fails on the documented local development setup.

**Prior for the kit.** The script runs on the Redis the target deploys, and
the test suite runs it against that version, not only against a hosted
service. Multi-key scripts use a hash tag.

**Maps to.** `distributed-limit` (script rules), `redis-cluster`,
`tests-in-the-target-app`.

## Library notes for blueprints

**Envoy local and global rate limit filters.** The local filter is a
lock-free token bucket on a monotonic clock, shared by all workers of one
Envoy, with 429 by default; it is a good `ip-limit-at-the-edge` and
per-instance cap but counts per Envoy unless `local_cluster_rate_limit` is
used (which had a reject-everything bug until PR #46702, 2026-11-02). Wildcard
descriptors keep only 20 buckets each by default, so per-IP limits through
dynamic descriptors evict callers. The global filter fails open by default
(`failure_mode_deny` false) with a 20 ms timeout, which meets
`distributed-limit/store-timeout` and needs an explicit choice for
`distributed-limit/outage-behavior-per-route`. Headers are an early draft and
off by default. Shadow mode had a bug that skipped enforced descriptors until
2026-08-24.

**envoyproxy/ratelimit.** Fixed windows aligned to the epoch, counted with
pipelined `INCRBY` and `EXPIRE`, keyed by descriptor, with the window chosen
from each instance's wall clock, so `distributed-limit/store-clock` is missed.
Over-limit requests keep incrementing by default. Its Redis timeout (10
seconds) is far above Envoy's 20 ms, so the outage behavior is Envoy's.
Shadow mode supports `log-only-rollout`. A 30-day "month" is not
`quota-ledger/period-rule`. There has been no tagged release since 2020;
deployments pin a commit image.

**nginx `limit_req`.** A leaky bucket in integer thousandths on a monotonic
clock, shared across workers through a locked zone, with careful handling of
small and large clock steps. Defaults to 503 (fails `rejection-response`
until `limit_req_status 429`), emits no headers, skips empty keys, and when
the zone cannot allocate even after forced eviction it rejects. The client
IP is whatever `realip` produces. `limit_req_dry_run` covers
`log-only-rollout`.

**HAProxy stick tables.** Rates are integer two-period sliding
approximations on a forward-only clock. A rate rule is an ACL plus an action,
and `http-request deny` defaults to 403. A full table purges old entries, or
with `nopurge` refuses new ones (inference: the request then passes). Peers
overwrite each other's values instead of summing, so active-active nodes do
not share one limit.

**Traefik RateLimit.** In memory it uses golang.org/x/time/rate per source
(65,536 sources at most), and with `redis` a Lua token bucket fed by the
node's clock (misses `distributed-limit/store-clock`). A Redis error answers
500 (fail closed, no per-route choice), and timeouts default to seconds. The
TTL ignores burst, so idle buckets come back full (open issue #13957). It
ignores cost, emits no RateLimit headers, holds requests up to half a token
interval before forwarding, and counts IPs from the right only when
`ipStrategy.depth` is set.

**Kong rate-limiting (open source).** Fixed calendar windows from
`ngx.time()`, a `local` policy by default (per node), Redis via a Lua
`INCR` that counts rejected requests, and a `local` or `cluster` policy that
reads before it writes (overshoot under concurrency). It fails open by
default (`fault_tolerant`), falls back to the client IP when no consumer is
found, and emits `RateLimit-*`, `X-RateLimit-*` and `Retry-After` with 429.
With `sync_rate` above zero the TTL arithmetic is wrong (open issue #14995).

**Sentinel.** Per-JVM sliding windows of two buckets on a cached wall clock,
pacing and warm-up controllers, and a cluster token server with local
fallback by default and a 20 ms client timeout. Hot-parameter limits keep an
LRU map whose evicted values lose their counts. Rejection is an exception,
which the Spring MVC adapter turns into 429 without `Retry-After`. Meets
`distributed-limit/store-timeout` in cluster mode; misses
`distributed-limit/store-clock` (no shared store clock).

**Bucket4j.** Integer token buckets with exact refill and correct handling of
a backwards clock. Over Redis it computes in the client with a Lua
compare-and-swap, using the client's wall clock (misses
`distributed-limit/store-clock`), with retries that were unbounded before
8.16.0 and can livelock on a hot key. Keys have no TTL by default (misses
`distributed-limit/keys-expire` until an expiration strategy is set), and the
refill-based expiry could expire buckets early before 8.22.0.
`ConsumptionProbe` gives the wait in nanoseconds for `Retry-After`.

**Resilience4j RateLimiter.** A per-JVM fixed-cycle limiter anchored to its
creation time, with no burst carry-over, on `nanoTime` with a CAS loop. It
waits up to 5 seconds by default, so set `timeoutDuration` to zero for
inbound limits. It has no distributed mode, ignores `permits` in the Spring 6
aspect (open issue #2546), and its semaphore variant can stop refilling after
a limit change (open issue #2489). Use it for outbound calls, not as the
kit's inbound limiter.

**Guava RateLimiter.** A per-object smooth limiter on a monotonic stopwatch
with `double` state, a fixed one second of burst, blocking `acquire`, and
"pay for the previous request" semantics that admit an oversized request at
once. Still marked `@Beta`. It is an outbound shaping tool; it has no keys,
no expiry and no store.

**Spring Cloud Gateway RequestRateLimiter.** A Redis Lua token bucket that
reads Redis `TIME` (meets `distributed-limit/store-clock`, at one-second
resolution), keyed by route and caller with a hash tag, with a cost per
request and 429. Two traps: a Redis error is silently allowed (fail open with
only a log line, so `distributed-limit/outage-counted` is missed), and the
script writes a time that stepped back, so it misses the double-credit part
of `distributed-limit/elapsed-floor-zero`. Unauthenticated requests get 403
by default because the key is the principal.

**Python `limits`, Flask-Limiter and slowapi.** `limits` offers fixed
window, moving window (an exact log, ruled out by `many-keys`) and sliding
window counter, with atomic Lua on Redis and hash tags for Redis Cluster.
Fixed windows count rejected hits. Flask-Limiter and slowapi default to an
in-memory store (per process) and to raising on storage errors; Flask-Limiter
has an in-memory fallback with backoff. Flask-Limiter's headers are off by
default and use `X-RateLimit-*`. slowapi's `get_ipaddr` trusts the raw
`X-Forwarded-For`, so use `get_remote_address` behind a configured proxy fix.

**rack-attack.** Epoch-aligned fixed windows in the Rails cache or Redis,
with every request counted, 429 without `Retry-After` by default, and 403 for
blocklists. It fails open only on connection errors; an out-of-memory Redis
error propagates. The key is whatever the discriminator returns; `req.ip`
trusts private ranges and the `Forwarded` header, so production configs key
on Rails' `remote_ip` instead. A memory store per process is called
ineffective by its own README.

**Rails `rate_limit`.** A fixed window per key starting at the first hit,
stored in the app's cache store, keyed by `remote_ip`, answering 429 with no
headers. It fails open silently when the cache store fails, is disabled by
the null store in tests, and is shared across processes only when the cache
store is. Cost is always one.

**System.Threading.RateLimiting and the ASP.NET Core middleware.** Solid
in-process primitives on a monotonic clock, including a concurrency limiter
whose lease covers the whole request. Traps: the middleware answers 503 by
default; no headers are emitted unless `OnRejected` copies `RetryAfter`;
partitions per key are unbounded and removed only after 10 idle seconds at
full permits; client IP requires the forwarded headers middleware with the
proxy listed; and everything is per process, so several instances multiply
the limit.

**golang.org/x/time/rate.** A per-object `float64` token bucket on a
monotonic clock with reservations and cancellation. It has no keys, no
expiry and no store. Calls that pass their own time, or that read the time
before contending for the lock, can move the stored time back and grant
extra tokens (open issue #65508), so pass `time.Now()` inside the call and do
not feed it out-of-order times.

**express-rate-limit.** A fixed window per key from the first hit, in
memory per process unless a store is configured, 429 by default, counting
rejected requests, failing closed (500) on store errors. Its IP handling is
the most careful in this survey (trust-proxy validations, IPv6 /56 by
default), but validations only log, and an advisory in 2026-03 showed the
IPv6 mask swallowing every IPv4-mapped client before 8.2.2. Standard headers
are off and legacy ones on by default. A 2026-10 advisory showed requests
held open across a window boundary uncounted under `skipFailedRequests` or
`skipSuccessfulRequests` before 8.7.2.

**rate-limiter-flexible.** Fixed windows in integer points from the first
consume, with an atomic Lua path on Redis (and classes explicitly named
non-atomic), weighted `consume`, an in-memory block cache and an insurance
limiter for store failure. A store error rejects the promise with the raw
error, so the caller must choose open or closed; there is no timeout unless
the timeouts wrapper is used. Duration 0 means keys never expire. No HTTP
layer: status and headers are the caller's job.

**@upstash/ratelimit.** Lua fixed window, sliding window approximation and
token bucket, built for serverless with a local block cache and analytics
through a `pending` promise. Traps: time is the client's `Date.now()`
(misses `distributed-limit/store-clock`); a timeout (5 seconds by default)
allows the request while an error throws; multi-region counts are not
strict; the token bucket refills in steps despite its docs; and since v2.1.0
scripts carry a flag that open-source Redis rejects.

**@nestjs/throttler.** An in-memory sliding log per key (memory grows with
hits), 429 with `Retry-After` and legacy `X-RateLimit-*` headers, keyed on
`req.ip` with IPv6 masked to /64 since 6.7.0. Records were never removed
before 6.7.0, and string TTLs from configuration corrupted expiry before
6.7.1. Several instances need a custom storage, which the core does not
provide.

## Contradictions with the SPEC

Status, 2026-11-15: both were applied to SPEC.md, along with the five
proposed slugs. The text below records the findings as they were before the
fix.

1. **Flooring elapsed time is not enough after a clock steps back.** SPEC
   section 3.3, `distributed-limit`, Clock bullet: "Elapsed time has a floor
   of zero, because the clock can step back after a failover and would
   otherwise remove tokens." golang.org/x/time/rate, Traefik's Redis script
   and Spring Cloud Gateway's script all floor elapsed time at zero and then
   store the earlier time, so the interval between the earlier and the later
   time is credited a second time once the clock catches up. golang/go
   #65508 (open since 2024-02-04) shows 7 grants where the configuration
   allows 6, and #71360 (2025-01-21) shows an admitted count hundreds of
   times the configured rate. The must-have's "Met when" ("adds no tokens
   and removes none") is right, but the blueprint should say that the stored
   refill time is the later of the stored value and now, and the vector case
   in SPEC section 6 (the third operation at an earlier time) needs a fourth
   operation that would expose a double credit.
   Sources: [rate.go at v0.16.0](https://github.com/golang/time/blob/v0.16.0/rate/rate.go#L375-L401);
   [golang/go #65508](https://github.com/golang/go/issues/65508);
   [lua.go at Traefik v3.7.19](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/lua.go#L41-L47);
   [request_rate_limiter.lua at v5.0.4](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/resources/META-INF/scripts/request_rate_limiter.lua#L17-L25).
2. **Integer arithmetic agrees exactly only below 2^53 in Lua.** SPEC section
   6: "All implementations use integer arithmetic so that Python, Lua and
   TypeScript agree exactly", with tokens added as
   `floor(elapsed_ms * refill_tokens * 1000 / period_ms)`. Redis runs Lua 5.1,
   whose only number type is a double, so the product is exact only while it
   stays below 2^53 (about 9.0 times 10^15). Because keys expire after a full
   refill, the elapsed time is bounded by roughly the refill time, so the
   product is bounded by about capacity times period times 1,000. That is
   small for a per-minute limit but not for a long one: a budget of
   100,000,000 tokens refilled per day gives one day (86,400,000 ms) times
   100,000,000 times 1,000, about 8.6 times 10^18, far above 2^53, while
   Python's integers stay exact, so the implementations would disagree.
   The fix has two parts: clamp the elapsed time to the time needed to refill
   from empty to full (this also guards a stored time that is missing or
   zero, which Spring Cloud Gateway's script treats as elapsed time since
   1970), and either reject at configuration time a limit whose capacity in
   thousandths times its period in milliseconds reaches 2^53, or compute the
   refill as whole periods plus a remainder so no product grows that large.
   (The same bound is expected for TypeScript numbers; that was not checked
   against the ECMAScript specification in this pass.)
   Sources: [Redis docs, Lua API reference](https://redis.io/docs/latest/develop/programmability/lua-api/);
   [Lua 5.1 reference manual, section 2.2](https://www.lua.org/manual/5.1/manual.html);
   [bucket4j issue #410](https://github.com/bucket4j/bucket4j/issues/410).

Checked and consistent:
- SPEC section 3.1 says nginx `limit_req` is a leaky bucket and section 4
  says it answers 503 unless configured; the code agrees.
- The coverage map entry `many-keys` says nginx evicts the least recently
  used state from a full zone. The code agrees and adds one case: when even a
  forced eviction leaves no room, the request is rejected with the configured
  status.
- SPEC section 3.2 says an in-process bucket under four workers admits four
  times the limit; the ASP.NET Core docs and rack-attack's README say the
  same of their in-memory stores.
- The coverage map says Kong uses window counters; the open source plugin is
  a fixed window and the closed source plugin's docs say it defaults to a
  sliding window.

## Source list

Code and releases (repository, file or page, date of the tag, commit or
release):

- envoyproxy/envoy, tag v1.40.2, 2026-10-27: [token_bucket_impl.h](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/common/common/token_bucket_impl.h), [token_bucket_impl.cc](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/common/common/token_bucket_impl.cc), [local_ratelimit_impl.cc](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/extensions/filters/common/local_ratelimit/local_ratelimit_impl.cc), [local_rate_limit.proto](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/local_ratelimit/v3/local_rate_limit.proto), [rate_limit.proto](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/filters/http/ratelimit/v3/rate_limit.proto), [common ratelimit.proto](https://github.com/envoyproxy/envoy/blob/v1.40.2/api/envoy/extensions/common/ratelimit/v3/ratelimit.proto)
- envoyproxy/envoy PRs: [#34789, 2024-07-14](https://github.com/envoyproxy/envoy/pull/34789); [#45848, 2026-06-30](https://github.com/envoyproxy/envoy/pull/45848); [#46390, 2026-08-24](https://github.com/envoyproxy/envoy/pull/46390); [#46702, 2026-11-02](https://github.com/envoyproxy/envoy/pull/46702)
- envoyproxy/envoy advisory [GHSA-c23c-rp3m-vpg3](https://github.com/envoyproxy/envoy/security/advisories/GHSA-c23c-rp3m-vpg3), CVE-2026-26330, 2026-03-10 (a global rate limit filter crash when a response-phase limit call failed directly; not used in a caveat above because it is a crash, not a limiting error)
- envoyproxy/ratelimit, commit 3dfe2f9, 2026-11-13: [fixed_cache_impl.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/redis/fixed_cache_impl.go), [cache_key.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/cache_key.go), [base_limiter.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/limiter/base_limiter.go), [utilities.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/utils/utilities.go), [time.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/utils/time.go), [settings.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/settings/settings.go), [service/ratelimit.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/service/ratelimit.go), [memcached/cache_impl.go](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/src/memcached/cache_impl.go), [README.md](https://github.com/envoyproxy/ratelimit/blob/3dfe2f9ad8ec4c8d4b037f2a955d3a50609c3b7e/README.md)
- envoyproxy/ratelimit issues: [#32, 2018-01-15](https://github.com/envoyproxy/ratelimit/issues/32); [#1053, 2026-01-29](https://github.com/envoyproxy/ratelimit/issues/1053)
- nginx/nginx, tag release-1.31.8, 2026-10-21: [ngx_http_limit_req_module.c](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c), [ngx_times.c](https://github.com/nginx/nginx/blob/release-1.31.8/src/core/ngx_times.c); [commit 7b9bc5d, 2018-05-30](https://github.com/nginx/nginx/commit/7b9bc5d4d1c061095a2391dbe32cf4d205c031bc)
- nginx docs, [ngx_http_limit_req_module](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html), no date verifiable
- haproxy/haproxy, tag v3.5-dev12, 2026-11-12: [freq_ctr-t.h](https://github.com/haproxy/haproxy/blob/v3.5-dev12/include/haproxy/freq_ctr-t.h), [freq_ctr.c](https://github.com/haproxy/haproxy/blob/v3.5-dev12/src/freq_ctr.c), [stick_table.c](https://github.com/haproxy/haproxy/blob/v3.5-dev12/src/stick_table.c), [clock.c](https://github.com/haproxy/haproxy/blob/v3.5-dev12/src/clock.c), [configuration.txt](https://github.com/haproxy/haproxy/blob/v3.5-dev12/doc/configuration.txt); issue [#1277, 2021-06-01](https://github.com/haproxy/haproxy/issues/1277)
- traefik/traefik, tag v3.7.19, 2026-11-13: [rate_limiter.go](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/rate_limiter.go), [in_memory_limiter.go](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/in_memory_limiter.go), [redis_limiter.go](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/redis_limiter.go), [lua.go](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/lua.go), [ttlmap.go](https://github.com/traefik/traefik/blob/v3.7.19/pkg/middlewares/ratelimiter/ttlmap/ttlmap.go), [ratelimit.md](https://github.com/traefik/traefik/blob/v3.7.19/docs/content/reference/routing-configuration/http/middlewares/ratelimit.md); [release v3.4.0, 2025-05-05](https://github.com/traefik/traefik/releases/tag/v3.4.0)
- traefik/traefik issues and PRs: [#6113, 2019-12-30](https://github.com/traefik/traefik/issues/6113); [#11753, 2025-05-23](https://github.com/traefik/traefik/pull/11753); [#12043, 2025-09-05](https://github.com/traefik/traefik/issues/12043); [#13704, 2026-08-17](https://github.com/traefik/traefik/issues/13704); [#13957, 2026-09-24](https://github.com/traefik/traefik/issues/13957)
- traefik/traefik advisory [GHSA-62c8-mh53-4cqv](https://github.com/traefik/traefik/security/advisories/GHSA-62c8-mh53-4cqv), CVE-2024-45410, 2024-09-19 (removal of forwarded headers by a client; checked, not limiter code)
- Kong/kong, tag 3.9.4, 2026-10-12: [handler.lua](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/handler.lua), [schema.lua](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/schema.lua), [expiration.lua](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/expiration.lua), [policies/init.lua](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/policies/init.lua), [timestamp.lua](https://github.com/Kong/kong/blob/3.9.4/kong/tools/timestamp.lua), [pdk/client.lua](https://github.com/Kong/kong/blob/3.9.4/kong/pdk/client.lua)
- Kong/kong PRs and issues: [#10559, 2023-05-31](https://github.com/Kong/kong/pull/10559); [#11859, 2023-11-07](https://github.com/Kong/kong/pull/11859); [#12003, 2023-11-17](https://github.com/Kong/kong/pull/12003); [#14995, 2026-09-10](https://github.com/Kong/kong/issues/14995); [#15018, 2026-09-24](https://github.com/Kong/kong/issues/15018)
- Kong docs: [rate-limiting-advanced](https://developer.konghq.com/plugins/rate-limiting-advanced/), no date verifiable; [window types](https://developer.konghq.com/gateway/rate-limiting/window-types/), no date verifiable
- alibaba/Sentinel, tag 1.8.10, 2026-05-21: [LeapArray.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/statistic/base/LeapArray.java), [TimeUtil.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/util/TimeUtil.java), [SampleCountProperty.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/node/SampleCountProperty.java), [ThrottlingController.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/controller/ThrottlingController.java), [ClusterFlowConfig.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/ClusterFlowConfig.java), [FlowRuleChecker.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-core/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/FlowRuleChecker.java), [ClusterConstants.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-cluster/sentinel-cluster-common-default/src/main/java/com/alibaba/csp/sentinel/cluster/ClusterConstants.java), [ParameterMetric.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-extension/sentinel-parameter-flow-control/src/main/java/com/alibaba/csp/sentinel/slots/block/flow/param/ParameterMetric.java), [DefaultBlockExceptionHandler.java](https://github.com/alibaba/Sentinel/blob/1.8.10/sentinel-adapter/sentinel-spring-webmvc-v6x-adapter/src/main/java/com/alibaba/csp/sentinel/adapter/spring/webmvc_v6x/callback/DefaultBlockExceptionHandler.java), [README.md](https://github.com/alibaba/Sentinel/blob/1.8.10/README.md)
- alibaba/Sentinel issues: [#1620, 2020-07-19](https://github.com/alibaba/Sentinel/issues/1620); [#1702, 2020-08-28](https://github.com/alibaba/Sentinel/issues/1702); [#2859, 2022-08-31](https://github.com/alibaba/Sentinel/issues/2859)
- bucket4j/bucket4j, tag 8.22.0, 2026-11-03: [BucketState64BitsInteger.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/BucketState64BitsInteger.java), [TimeMeter.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/TimeMeter.java), [LocalBucketBuilder.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/local/LocalBucketBuilder.java), [ClientSideConfig.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/distributed/proxy/ClientSideConfig.java), [AbstractCompareAndSwapBasedProxyManager.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/distributed/proxy/generic/compare_and_swap/AbstractCompareAndSwapBasedProxyManager.java), [LuaScripts.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-redis/bucket4j-redis-common/src/main/java/io/github/bucket4j/redis/consts/LuaScripts.java), [AbstractRedisProxyManagerBuilder.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-redis/bucket4j-redis-common/src/main/java/io/github/bucket4j/redis/AbstractRedisProxyManagerBuilder.java), [ConsumptionProbe.java](https://github.com/bucket4j/bucket4j/blob/8.22.0/bucket4j-core/src/main/java/io/github/bucket4j/ConsumptionProbe.java), [README.md](https://github.com/bucket4j/bucket4j/blob/8.22.0/README.md)
- bucket4j/bucket4j issues, PRs and releases: [#410, 2023-10-03](https://github.com/bucket4j/bucket4j/issues/410); [#556, 2025-12-08](https://github.com/bucket4j/bucket4j/issues/556); [#558, 2025-12](https://github.com/bucket4j/bucket4j/issues/558); [#603, 2026-07-22](https://github.com/bucket4j/bucket4j/issues/603); [#644, 2026-10-26](https://github.com/bucket4j/bucket4j/pull/644); [release 8.16.0, 2025-12-28](https://github.com/bucket4j/bucket4j/releases/tag/8.16.0)
- resilience4j/resilience4j, tag v2.4.0, 2026-03-14: [AtomicRateLimiter.java](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/internal/AtomicRateLimiter.java), [SemaphoreBasedRateLimiter.java](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/internal/SemaphoreBasedRateLimiter.java), [RateLimiterConfig.java](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/RateLimiterConfig.java), [RateLimiter.java](https://github.com/resilience4j/resilience4j/blob/v2.4.0/resilience4j-ratelimiter/src/main/java/io/github/resilience4j/ratelimiter/RateLimiter.java), [README.adoc](https://github.com/resilience4j/resilience4j/blob/v2.4.0/README.adoc)
- resilience4j/resilience4j issues: [#350, 2019-02-27](https://github.com/resilience4j/resilience4j/issues/350); [#1356, 2021-02-26](https://github.com/resilience4j/resilience4j/issues/1356); [#2489, 2026-06-30](https://github.com/resilience4j/resilience4j/issues/2489); [#2546, 2026-10-11](https://github.com/resilience4j/resilience4j/issues/2546)
- google/guava, tag v33.8.0, 2026-11-02: [RateLimiter.java](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/RateLimiter.java), [SmoothRateLimiter.java](https://github.com/google/guava/blob/v33.8.0/guava/src/com/google/common/util/concurrent/SmoothRateLimiter.java); issues [#1707, 2014](https://github.com/google/guava/issues/1707), [#3044, 2018](https://github.com/google/guava/issues/3044), [#5612, 2021-06-17](https://github.com/google/guava/issues/5612), [#6205, 2022-10-12](https://github.com/google/guava/issues/6205)
- spring-cloud/spring-cloud-gateway, tag v5.0.4, 2026-10-22 (EDT): [request_rate_limiter.lua](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/resources/META-INF/scripts/request_rate_limiter.lua), [RedisRateLimiter.java](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/ratelimit/RedisRateLimiter.java), [RequestRateLimiterGatewayFilterFactory.java](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/spring-cloud-gateway-server-webflux/src/main/java/org/springframework/cloud/gateway/filter/factory/RequestRateLimiterGatewayFilterFactory.java), [requestratelimiter-factory.adoc](https://github.com/spring-cloud/spring-cloud-gateway/blob/v5.0.4/docs/modules/ROOT/pages/spring-cloud-gateway-server-webflux/gatewayfilter-factories/requestratelimiter-factory.adoc)
- spring-cloud/spring-cloud-gateway issues and commit: [#2288, 2021-07-07](https://github.com/spring-cloud/spring-cloud-gateway/issues/2288); [#2411, 2021-10-21](https://github.com/spring-cloud/spring-cloud-gateway/issues/2411); [commit ad22f98, 2021-10-21](https://github.com/spring-cloud/spring-cloud-gateway/commit/ad22f98125)
- Spring Cloud Gateway advisory [GHSA-6j2q-c73v-97c5](https://github.com/advisories/GHSA-6j2q-c73v-97c5), CVE-2025-41235, 2025-05-30
- alisaifee/limits, tag 5.8.0, 2026-02-05: [strategies.py](https://github.com/alisaifee/limits/blob/5.8.0/limits/strategies.py), [storage/memory.py](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/memory.py), [storage/redis.py](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/redis.py), [storage/memcached.py](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/memcached.py), [storage/mongodb.py](https://github.com/alisaifee/limits/blob/5.8.0/limits/storage/mongodb.py), [incr_expire.lua](https://github.com/alisaifee/limits/blob/5.8.0/limits/resources/redis/lua_scripts/incr_expire.lua), [acquire_sliding_window.lua](https://github.com/alisaifee/limits/blob/5.8.0/limits/resources/redis/lua_scripts/acquire_sliding_window.lua), [HISTORY.rst](https://github.com/alisaifee/limits/blob/5.8.0/HISTORY.rst)
- alisaifee/flask-limiter, tag 4.1.1, 2025-12-06: [_extension.py](https://github.com/alisaifee/flask-limiter/blob/4.1.1/flask_limiter/_extension.py), [util.py](https://github.com/alisaifee/flask-limiter/blob/4.1.1/flask_limiter/util.py); docs [configuration](https://flask-limiter.readthedocs.io/en/stable/configuration.html) and [recipes](https://flask-limiter.readthedocs.io/en/stable/recipes.html), no date verifiable
- laurentS/slowapi, tag v0.1.10, 2026-06-13: [extension.py](https://github.com/laurentS/slowapi/blob/v0.1.10/slowapi/extension.py), [util.py](https://github.com/laurentS/slowapi/blob/v0.1.10/slowapi/util.py)
- rack/rack-attack, tag v6.8.0, 2025-10-14: [cache.rb](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/cache.rb), [throttle.rb](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/throttle.rb), [configuration.rb](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/configuration.rb), [redis_proxy.rb](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/store_proxy/redis_proxy.rb), [dalli_proxy.rb](https://github.com/rack/rack-attack/blob/v6.8.0/lib/rack/attack/store_proxy/dalli_proxy.rb), [README.md](https://github.com/rack/rack-attack/blob/v6.8.0/README.md), [CHANGELOG.md](https://github.com/rack/rack-attack/blob/v6.8.0/CHANGELOG.md)
- rack/rack-attack issues and PRs: [#145, 2015-11-04](https://github.com/rack/rack-attack/issues/145); [#511, 2020-12-20](https://github.com/rack/rack-attack/issues/511); [#577, 2022-03-18](https://github.com/rack/rack-attack/pull/577); [#578, 2022-03-21](https://github.com/rack/rack-attack/pull/578); [#721, 2026-11-12](https://github.com/rack/rack-attack/pull/721)
- rack/rack, tag v3.2.6, 2026-04-01: [request.rb](https://github.com/rack/rack/blob/v3.2.6/lib/rack/request.rb)
- rails/rails, tag v8.1.4.1, 2026-11-04: [rate_limiting.rb](https://github.com/rails/rails/blob/v8.1.4.1/actionpack/lib/action_controller/metal/rate_limiting.rb), [remote_ip.rb](https://github.com/rails/rails/blob/v8.1.4.1/actionpack/lib/action_dispatch/middleware/remote_ip.rb), [redis_cache_store.rb](https://github.com/rails/rails/blob/v8.1.4.1/activesupport/lib/active_support/cache/redis_cache_store.rb), [production.rb.tt](https://github.com/rails/rails/blob/v8.1.4.1/railties/lib/rails/generators/rails/app/templates/config/environments/production.rb.tt), [sessions_controller.rb.tt](https://github.com/rails/rails/blob/v8.1.4.1/railties/lib/rails/generators/rails/authentication/templates/app/controllers/sessions_controller.rb.tt)
- rails/rails issues and PRs: [#54178, 2025-01-09](https://github.com/rails/rails/issues/54178); [#55305, 2025-07-07](https://github.com/rails/rails/issues/55305); [#58558, 2026-08-25](https://github.com/rails/rails/pull/58558)
- dotnet/runtime, tag v10.0.15, commit 2026-10-20: [TokenBucketRateLimiter.cs](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/TokenBucketRateLimiter.cs), [FixedWindowRateLimiterOptions.cs](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/FixedWindowRateLimiterOptions.cs), [ConcurrencyLimiter.cs](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/ConcurrencyLimiter.cs), [DefaultPartitionedRateLimiter.cs](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/DefaultPartitionedRateLimiter.cs), [RateLimiterHelper.cs](https://github.com/dotnet/runtime/blob/v10.0.15/src/libraries/System.Threading.RateLimiting/src/System/Threading/RateLimiting/RateLimiterHelper.cs)
- dotnet/runtime issues and PRs: [#124498, 2026-03-26](https://github.com/dotnet/runtime/pull/124498); [#130027, 2026-06-30](https://github.com/dotnet/runtime/pull/130027); [#131175, 2023-11-27](https://github.com/dotnet/runtime/issues/131175); [#131225, 2026-08-14](https://github.com/dotnet/runtime/pull/131225)
- dotnet/aspnetcore, tag v10.0.15, commit 2026-10-21: [RateLimiterOptions.cs](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/RateLimiting/src/RateLimiterOptions.cs), [RateLimitingMiddleware.cs](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/RateLimiting/src/RateLimitingMiddleware.cs), [ForwardedHeadersOptions.cs](https://github.com/dotnet/aspnetcore/blob/v10.0.15/src/Middleware/HttpOverrides/src/ForwardedHeadersOptions.cs); issues [#41861, 2022-05-26](https://github.com/dotnet/aspnetcore/issues/41861), [#65792, 2026-03-16](https://github.com/dotnet/aspnetcore/issues/65792)
- Microsoft Learn, [rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0), ms.date 2026-10-27
- golang/time, tag v0.16.0, 2026-08-19: [rate.go](https://github.com/golang/time/blob/v0.16.0/rate/rate.go)
- golang/go issues: [#65508, 2024-02-04](https://github.com/golang/go/issues/65508); [#71154, 2025-01-07](https://github.com/golang/go/issues/71154); [#71360, 2025-01-21](https://github.com/golang/go/issues/71360); [#80698, 2026-08-03](https://github.com/golang/go/issues/80698)
- express-rate-limit/express-rate-limit, tag v8.7.4, 2026-11-09: [rate-limit.ts](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/rate-limit.ts), [memory-store.ts](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/memory-store.ts), [headers.ts](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/headers.ts), [validations.ts](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/validations.ts), [ip-key-generator.ts](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/source/ip-key-generator.ts), [stores.mdx](https://github.com/express-rate-limit/express-rate-limit/blob/v8.7.4/docs/reference/stores.mdx); [release v8.0.0, 2025-07-15](https://github.com/express-rate-limit/express-rate-limit/releases/tag/v8.0.0)
- express-rate-limit advisories: [GHSA-46wh-pxpv-q5gq](https://github.com/express-rate-limit/express-rate-limit/security/advisories/GHSA-46wh-pxpv-q5gq), CVE-2026-30827, 2026-03-05; [GHSA-j3cq-92fq-qg5f](https://github.com/express-rate-limit/express-rate-limit/security/advisories/GHSA-j3cq-92fq-qg5f), 2026-10-29
- express-rate-limit issues: [#234, 2021-05-11](https://github.com/express-rate-limit/express-rate-limit/issues/234); [#309, 2022-07-09](https://github.com/express-rate-limit/express-rate-limit/issues/309)
- animir/node-rate-limiter-flexible, tag v11.4.1, 2026-11-10: [RateLimiterRedis.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterRedis.js), [RateLimiterAbstract.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterAbstract.js), [RateLimiterStoreAbstract.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterStoreAbstract.js), [RateLimiterInsuredAbstract.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterInsuredAbstract.js), [RateLimiterQueue.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterQueue.js), [RLWrapperTimeouts.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RLWrapperTimeouts.js), [RateLimiterCluster.js](https://github.com/animir/node-rate-limiter-flexible/blob/v11.4.1/lib/RateLimiterCluster.js); releases [v9.1.0, 2026-02-01](https://github.com/animir/node-rate-limiter-flexible/releases/tag/v9.1.0), [v11.4.0, 2026-11-08](https://github.com/animir/node-rate-limiter-flexible/releases/tag/v11.4.0)
- upstash/ratelimit-js, tag v2.2.1, 2026-11-12: [ratelimit.ts](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/ratelimit.ts), [single.ts](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/single.ts), [multi.ts](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/multi.ts), [cache.ts](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/cache.ts), [lua-scripts/single.ts](https://github.com/upstash/ratelimit-js/blob/v2.2.1/src/lua-scripts/single.ts), [features.md](https://github.com/upstash/ratelimit-js/blob/v2.2.1/skills/features.md)
- upstash/ratelimit-js issues and PRs: [#71, 2023-11-20](https://github.com/upstash/ratelimit-js/issues/71); [#161, 2026-09-18](https://github.com/upstash/ratelimit-js/pull/161); [#162, 2026-09-29](https://github.com/upstash/ratelimit-js/issues/162); [#165, 2026-10-19](https://github.com/upstash/ratelimit-js/pull/165); [#166, 2026-10-20](https://github.com/upstash/ratelimit-js/pull/166); [#167, 2026-10-23](https://github.com/upstash/ratelimit-js/pull/167)
- nestjs/throttler, tag v6.7.1, 2026-09-24: [throttler.service.ts](https://github.com/nestjs/throttler/blob/v6.7.1/src/throttler.service.ts), [throttler.guard.ts](https://github.com/nestjs/throttler/blob/v6.7.1/src/throttler.guard.ts), [ip.ts](https://github.com/nestjs/throttler/blob/v6.7.1/src/ip.ts); releases [v6.7.0, 2026-09-17](https://github.com/nestjs/throttler/releases/tag/v6.7.0), [v6.7.1, 2026-09-24](https://github.com/nestjs/throttler/releases/tag/v6.7.1)
- nestjs/docs.nestjs.com, [rate-limiting.md](https://github.com/nestjs/docs.nestjs.com/blob/master/content/security/rate-limiting.md), commit 2026-10-27
- istio/istio, tag 1.32.0, 2026-11-09: [rate-limit-service.yaml](https://github.com/istio/istio/blob/1.32.0/samples/ratelimit/rate-limit-service.yaml), [productpage_envoy_ratelimit.yaml](https://github.com/istio/istio/blob/1.32.0/samples/bookinfo/policy/productpage_envoy_ratelimit.yaml)

Language and store references:

- Redis docs, [Lua API reference](https://redis.io/docs/latest/develop/programmability/lua-api/), no date verifiable
- Lua.org, [Lua 5.1 reference manual](https://www.lua.org/manual/5.1/manual.html), no date verifiable

Qualification evidence (registry and dependency figures, all read 2026-11-15):

- Docker Hub repository API for envoyproxy/envoy, envoyproxy/ratelimit, library/nginx, library/haproxy, library/traefik and library/kong (hub.docker.com/v2/repositories), read 2026-11-15
- [npm downloads API](https://api.npmjs.org/downloads/point/last-month/express-rate-limit) for express-rate-limit, rate-limiter-flexible, @upstash/ratelimit and @nestjs/throttler, window 2026-10-16 to 2026-11-14
- [pypistats API](https://pypistats.org/api/packages/limits/recent) for limits, flask-limiter, slowapi and django-ratelimit, read 2026-11-15
- [rubygems.org API](https://rubygems.org/api/v1/gems/rack-attack.json) for rack-attack and actionpack, read 2026-11-15
- [NuGet search API](https://azuresearch-usnc.nuget.org/query?q=packageid:System.Threading.RateLimiting), read 2026-11-15
- [pkg.go.dev imported-by for golang.org/x/time/rate](https://pkg.go.dev/golang.org/x/time/rate?tab=importedby), read 2026-11-15
- deps.dev dependents API for resilience4j-ratelimiter and guava, read 2026-11-15
- GitHub dependents pages for [alibaba/Sentinel](https://github.com/alibaba/Sentinel/network/dependents), [bucket4j/bucket4j](https://github.com/bucket4j/bucket4j/network/dependents) and [spring-cloud/spring-cloud-gateway](https://github.com/spring-cloud/spring-cloud-gateway/network/dependents), read 2026-11-15
- Adopter files: [n8n packages/cli/package.json](https://github.com/n8n-io/n8n/blob/master/packages/cli/package.json), commit 2026-11-13; [cal.com package.json](https://github.com/calcom/cal.com/blob/main/package.json), commit 2026-10-28; [cds-snc/forms-api package.json](https://github.com/cds-snc/forms-api/blob/main/package.json), commit 2026-10-21; [dubinc/dub apps/web/package.json](https://github.com/dubinc/dub/blob/main/apps/web/package.json), commit 2026-10-26; [gitlabhq Gemfile](https://github.com/gitlabhq/gitlabhq/blob/master/Gemfile), repo commit 2026-10-23; [mastodon rack_attack.rb](https://github.com/mastodon/mastodon/blob/main/config/initializers/rack_attack.rb), changed 2026-09-23; [apache/airflow providers/fab/pyproject.toml](https://github.com/apache/airflow/blob/main/providers/fab/pyproject.toml), commit 2026-11-05; [mlflow pyproject.toml](https://github.com/mlflow/mlflow/blob/master/pyproject.toml), no date verifiable; [kubernetes/client-go throttle.go](https://github.com/kubernetes/client-go/blob/master/util/flowcontrol/throttle.go), file commit 2021-08-25

Unconfirmed claims, with what was tried:

- Upstash cachedFixedWindow may never set a TTL: inferred from the missing
  `tonumber` in the script; not reproduced and no issue found.
- The CVE number for express-rate-limit advisory GHSA-j3cq-92fq-qg5f is given
  by the advisory API as CVE-2026-126204; it was not checked against the CVE
  list, so this file cites the advisory by its GHSA ID only.
- HAProxy admitting requests when a stick table refuses new entries: inferred
  from `stksess_new` returning NULL; the caller path was not traced.
- Kong's behavior when its shared dictionary is full: inferred from logged
  increment errors; nginx shared dictionary semantics were not read.
- Spring Cloud Gateway never storing state when capacity divided by rate is
  below 0.5: inferred from the TTL guard in the script.
- Envoy's local bucket possibly denying a request whose time was read before
  another thread's compare-and-swap: inferred from the code; no issue found.
- Whether JavaScript numbers share the 2^53 bound in the second SPEC
  contradiction: not checked against the ECMAScript specification (the page
  fetched did not include the Number type text).
