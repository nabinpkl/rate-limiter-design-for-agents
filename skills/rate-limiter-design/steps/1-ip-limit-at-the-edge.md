# One API, a per-IP limit at the edge

Step slug: `ip-limit-at-the-edge`. First of the five built steps. Must-haves are
written `ip-limit-at-the-edge/<must-have-slug>`. Their classes are defined in
[failure-classes.md](../failure-classes.md), and the checks that apply to every
step are in [common-checks.md](../common-checks.md).

## Situation

One API, reachable from the internet, with anonymous or mixed traffic. The
threat is volume from one source: a scraper, a misbehaving client, a single
machine flooding. The job of this limit is to protect the servers. It is not
fairness between customers (`identity-limit-one-server`) and not a paid
allowance (`quota-ledger`).

## Signals

This step applies when any of these hold:

- The intake answer to "what is being protected" includes the server or the
  API from floods.
- Callers are anonymous, or some routes are reachable before authentication
  (login, signup, public reads).
- The code has a per-IP limit in application middleware (`request.client.host`,
  `X-Forwarded-For`, `remote_addr` used as a limiter key).
- The deployment has a CDN, WAF, load balancer or gateway in front of the app
  (Cloudflare, CloudFront, an ALB, nginx, Envoy, Traefik, a Kubernetes
  Gateway), or should have one.

## Blueprint

1. **Put the per-IP limit at the edge.** The edge is the CDN, WAF or gateway in
   front of the app. A request the app rejects has already cost a connection,
   request parsing and a worker. Under a flood the app spends its CPU refusing
   traffic, and legitimate requests queue behind the refusals. The measured run
   below shows the size of the difference. Where there is no edge yet, a
   reverse proxy on the same host (nginx `limit_req`) is the first step; an
   in-app IP limit is acceptable only for a small API with no flood risk, and is
   recorded as `edge-enforces-ip-limit` not met.
2. **Accept traffic at the origin only from the edge.** If the origin is
   reachable directly, a caller skips the edge and every limit on it. The
   strongest options are a private network or tunnel between edge and origin,
   or mutual TLS from the edge (an authenticated origin pull). An allowlist of
   the edge's published IP ranges is weaker, because other customers of the
   same edge share those ranges. After moving an existing API behind an edge,
   change the origin's address: the old one is already known.
3. **Read the client address from the trusted hop, never from what the client
   wrote.** Behind a proxy the socket address is the proxy. Use the edge's own
   header (Cloudflare `CF-Connecting-IP`), or the `X-Forwarded-For` entry
   counted from the right by the number of trusted proxies: each proxy appends
   the address it received the request from, and everything to the left of
   those entries was written by the client. Believe the headers only when the
   socket peer is a trusted proxy. Parse ports (`203.0.113.7:51234`) and
   brackets (`[2001:db8::1]:443`) off the entry. When no trustworthy address
   exists, the request gets an explicit decision (see the common check
   `empty-key-decided`), never a silent pass.
4. **Normalize, then group.** Convert an IPv4-mapped IPv6 address
   (`::ffff:192.0.2.1`) to IPv4 before anything else. Key IPv4 by the full
   address. Key native IPv6 by its /64, since one subscriber holds at least a
   /64. Add a second, looser limit by /56, because a home site usually gets a
   /56, which holds 256 /64 prefixes.
5. **Size the limit for a shared address.** An office, a university, or a
   mobile carrier's NAT puts many people behind one IPv4 address. Set the IP
   limit high enough for that, and do not count requests with a verified
   identity against it: their strict limit is per identity
   (`identity-limit-one-server`). Verified means the edge itself checked the
   credential (a JWT signature, an API key lookup at the gateway). An edge
   that only sees an `Authorization` header cannot tell a real token from a
   made-up one, so skipping the IP limit on the header's presence lets any
   client skip it. Such an edge counts every request against the IP limit,
   and the headroom comes from sizing that limit. See the `shared-ip` scene
   below.
6. **Use the edge's algorithm, knowing what it is.** Edges differ: nginx
   `limit_req` is a leaky bucket, AWS API Gateway a token bucket, Cloudflare a
   sliding window approximation, Kong's open source plugin a fixed window.
   Where only windows are offered, prefer the sliding window counter. A fixed
   window admits up to twice its limit across a window boundary, at every
   boundary, to any client that times its requests for it. A sliding window
   counter and a token bucket can also admit close to twice the limit in some
   one-second span, but only to a client that was quiet just before (see the
   `window-edge` scene, and [algorithms.md](../algorithms.md) for how each
   algorithm decides). nginx `burst=N nodelay` admits N + 1 requests at once.
7. **Treat edge limits as approximate.** Edges count per data center or per
   node, so the effective limit can be a multiple of the configured one. They
   protect servers. They never enforce a paid allowance or a spend cap.

Defaults, to be adjusted by [choosing-the-numbers.md](../choosing-the-numbers.md):
20 requests per second per address with a burst of 40 on public routes; 100
requests per second with a burst of 200 per IPv6 /56.

### Reference configuration (nginx)

The kit's local edge. `njs` computes the keys, because nginx's core variables
cannot group IPv6 by prefix. nginx does not count a request whose key is
empty, so the main key is never empty.

```nginx
load_module modules/ngx_http_js_module.so;
http {
    js_import client_keys from /etc/nginx/njs/client_keys.js;
    js_set $ip_limit_key client_keys.ipLimitKey;          # ipv4:<addr> or ipv6:<first 64 bits>::/64
    js_set $ip_coarse_key client_keys.coarseIpLimitKey;    # ipv6 /56, empty for IPv4
    js_set $retry_after_jittered client_keys.retryAfterSeconds;

    limit_req_zone $ip_limit_key zone=per_ip:10m rate=20r/s;
    limit_req_zone $ip_coarse_key zone=per_ipv6_56:10m rate=100r/s;
    limit_req_status 429;                                  # the default is 503
    limit_req_log_level info;                              # the access log below carries rejections

    # One JSON line per rejected or would-be-rejected request: key, route, request ID.
    log_format limit_decision escape=json '{"decision":"$limit_req_status","key":"$ip_limit_key",'
        '"route":"$uri","status":$status,"request_id":"$request_id"}';
    map $limit_req_status $log_limit_decision { REJECTED 1; REJECTED_DRY_RUN 1; default 0; }
    access_log /dev/stdout limit_decision if=$log_limit_decision;

    server {
        location = /healthz { return 404; }                # health checks stay on the private network
        location / {
            limit_req zone=per_ip burst=40 nodelay;
            limit_req zone=per_ipv6_56 burst=200 nodelay;
            include /etc/nginx/enforcement/mode.conf;      # limit_req_dry_run off (enforce) or on (log-only)
            error_page 429 = @rate_limited;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_pass http://api;
        }
        location @rate_limited {
            default_type application/json;
            add_header Retry-After $retry_after_jittered always;
            add_header Cache-Control no-store always;
            return 429 '{"error":{"type":"rate_limited"},"request_id":"$request_id"}';
        }
    }
}
```

The app behind it reads the client address with one trusted proxy: the
rightmost `X-Forwarded-For` entry, believed only when the socket peer is the
edge.

Log-only and the off switch are the same setting. `limit_req_dry_run on`
makes every decision and logs it as `REJECTED_DRY_RUN` but rejects nothing.
It is switched by editing the included file and reloading nginx, which tests
the new configuration and keeps the running one when the test fails.
`limit_req_dry_run` is set per location, not per limit, so both limits switch
together, and a new limit that should run log-only beside enforced ones needs
a location of its own. nginx stops at the first limit that would reject and
charges none of them, in dry run as in enforcement, so the log names one
limit per request. nginx open source has no per-outcome counters, so
decisions are counted from this log.

### Cloudflare equivalent (not verified against a live account)

A WAF rate limiting rule with the IP characteristic, matching the public
routes, with a period of 10 seconds, 200 requests per period, the Block
action and a duration of 10 seconds. The origin reads `CF-Connecting-IP` and
accepts traffic only through a Cloudflare Tunnel or with Authenticated Origin
Pulls. How Cloudflare groups IPv6 addresses in rate limiting rules could not be
confirmed from its documentation; check the dashboard, or keep the /64 and
/56 grouping in a second limit at the origin.

## Must-haves

| Slug | Class | Met when | How an audit checks it |
|---|---|---|---|
| `edge-enforces-ip-limit` | `scale-or-attack-only` | The per-IP limit is configured at the CDN, WAF or gateway, not in the app process, and every edge listener, host and location that proxies to the origin applies it | Edge configuration in the repository (nginx, Envoy, Traefik, Gateway API, Terraform for a CDN), every listener and location that proxies to the origin, including ones added for tests or measurement. If the edge is configured outside the repository: cannot verify, and ask the owner for the rule |
| `origin-accepts-edge-only` | `standing-bypass` | The origin rejects traffic that did not come through the edge (private network or tunnel, mutual TLS, or at least the edge's IP ranges) | Compose or Kubernetes: the app has no published port or public Service. Cloud: security groups or firewall rules. Otherwise ask |
| `client-ip-from-trusted-hop` | `standing-bypass` | The client address is the edge's own header or the forwarded-header entry counted from the right by the number of trusted proxies, believed only from a trusted peer, with ports and brackets parsed off; the leftmost entry is never used | Find the limiter's key function and the framework's proxy-trust setting (uvicorn `--forwarded-allow-ips`, Express `trust proxy`, Rails `trusted_proxies`, ASP.NET `ForwardedHeadersOptions`). `split(",")[0]` on the header is a miss |
| `ipv4-mapped-normalized` | `blocks-legitimate-callers` | An IPv4-mapped IPv6 address is converted to IPv4 before any prefix is applied | The key function, on a server that listens on IPv6 with IPv4 accepted on the same socket |
| `ipv6-grouped-by-64` | `standing-bypass` | Native IPv6 clients are keyed by their /64 prefix | The key function. A key made from the full IPv6 address is a miss |
| `ipv6-coarse-prefix-limit` | `scale-or-attack-only` | A second, looser limit counts IPv6 clients by /56 | A second zone, rule or key. Needed once IPv6 traffic is significant or under a targeted flood |
| `shared-ip-headroom` | `blocks-legitimate-callers` | The IP limit is sized for a shared address, and requests with a verified identity are not counted against it, where verified means the edge checked the credential itself | The limit's recorded reason, and whether authenticated routes skip the IP limit or have their own. A skip keyed on a header's presence (`$http_authorization` in an nginx `map`, a WAF rule matching "header exists") without verification at the edge is a `standing-bypass` finding: any client can send the header |

## Traps

| Trap | Symptom |
|---|---|
| Key from the leftmost `X-Forwarded-For` entry | A client sends a new value on every request and gets a new bucket every time |
| Key from the socket address behind a proxy | Every caller has the proxy's address and shares one bucket, so one heavy caller blocks everyone |
| Key from the full IPv6 address | One subscriber rotates through its /64 and is never limited |
| Origin port published next to the edge | Callers skip the edge; the limit exists only for those who use it |
| Edge key that can be empty (`$http_x_api_key` in nginx) | nginx does not count a request with an empty key, so anonymous requests are never limited |
| Per-IP limit only in the app | Under a flood the app's CPU goes to rejections, and legitimate requests slow down |
| nginx default status | `limit_req` answers 503 unless `limit_req_status 429` is set, so clients and monitors read an outage |

## Measured result

Recipe: `just measure-edge` in the kit's repository (the reference stack in
Docker Compose: nginx 1.31.8 as the edge, a FastAPI app with one uvicorn
worker, each limited to one CPU). One client floods `GET /public/ping` with 200
connections for 20 seconds while a second client, from another address, sends
10 requests per second. The limit is 20 requests per second per address with a
burst of 40. The in-app limit exists only for this comparison, so it has no
log or switch of its own. Over the span from the flood's first admitted
request to its last, the most each placement can admit is:

- nginx: 1 + burst + rate × span, because `burst=40 nodelay` admits 41
  requests at once;
- the app's token bucket: capacity + rate × span, so 40 at once.

Run on 2026-11-15 on an Apple M2 Pro with Docker Desktop, with the edge
logging every rejection (admitted span 19.99 s at the edge, 20.0 s in the app):

| Where the flood was rejected | Flood requests | Flood admitted | Bound | App CPU | Edge CPU | Probe p50 | Probe p99 |
|---|---|---|---|---|---|---|---|
| No flood (baseline) | 0 | 0 | | 1.1 s | 0.1 s | 3.4 ms | 15 ms |
| At the edge | 323,323 | 439 | 440 | 2.4 s | 15.3 s | 1.2 ms | 418 ms |
| In the app | 405,608 | 439 | 440 | 18.5 s | 12.1 s | 4.3 ms | 208 ms |

What it shows:

- Both placements held the limit: each admitted no more than its bound.
- Rejecting in the app cost the app almost eight times the CPU (18.5 s
  against 2.4 s, 88% of its one CPU). All 140 probe requests succeeded in
  every mode.
- The edge's own CPU rose instead (15.3 s), because the local edge has one
  CPU and the flood, plus a log line for each of its 322,884 rejections, used
  most of it. The saving is real when the edge has more capacity than the
  origin, which is the case for a CDN and usually for a dedicated gateway
  tier. An edge on the same small host only moves the cost. A flood also
  becomes a flood of log lines, one per rejection, so the log pipeline has to
  be sized for it.
- Probe latency is not a stable result on this stack. Across three runs the
  same day, the probe's p99 was higher at the edge in two and higher in the
  app in one, between 14 ms and 418 ms. CPU is the number to read.

## Scenes

<!-- scene: window-edge -->

<!-- scene: shared-ip -->

## Next situations

- Callers have API keys or accounts: `identity-limit-one-server`.
- Many attacking addresses, each under the limit: coverage map entry
  [`distributed-sources`](../coverage-map.md#distributed-sources).
- Login, one-time codes or password reset on public routes: coverage map
  entry [`login-otp-reset`](../coverage-map.md#login-otp-reset).
- IP addresses are personal data under the law that applies: coverage map
  entry [`ip-address-privacy`](../coverage-map.md#ip-address-privacy).
- Serverless or edge functions in front of the app: coverage map entry
  [`serverless-functions`](../coverage-map.md#serverless-functions).

## Sources

- [nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html): leaky bucket, `limit_req_status` default 503, LRU eviction from a full zone, empty keys not counted.
- [nginx ngx_http_limit_req_module.c at release-1.31.8, 2026-10-21](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L257-L285): `limit_req_dry_run` is per location, the first limit that would reject ends the check, and no limit is charged for a rejected request.
- [nginx docs, ngx_http_realip_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_realip_module.html): trusted proxies and the forwarded header.
- [Cloudflare docs, HTTP headers, 2026-10-28](https://developers.cloudflare.com/fundamentals/reference/http-headers/): `CF-Connecting-IP`.
- [Cloudflare docs, protect your origin server, 2026-10-02](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/): tunnels and authenticated origin pulls over IP allowlists.
- [Cloudflare docs, request rate calculation, 2026-04-16](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/): counting per data center, so the limit is approximate.
- [AWS docs, ALB X-Forwarded headers, no date verifiable](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/x-forwarded-headers.html): how the load balancer appends to the header.
- [AWS docs, API Gateway throttling, no date verifiable](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html): a token bucket, applied on a best-effort basis.
- [RFC 6177, 2011-03](https://www.rfc-editor.org/rfc/rfc6177): end sites get more than one /64; /56 for homes.
- [RFC 6269, 2011-06](https://www.rfc-editor.org/rfc/rfc6269): many users behind one shared address.
- [express-rate-limit advisory GHSA-46wh-pxpv-q5gq, CVE-2026-30827, 2026-03-05](https://github.com/express-rate-limit/express-rate-limit/security/advisories/GHSA-46wh-pxpv-q5gq): IPv4-mapped addresses put every IPv4 client in one IPv6 bucket.
- [Google SRE book, Handling Overload, 2017](https://sre.google/sre-book/handling-overload/): rejecting a request is not free for the server that rejects it.
