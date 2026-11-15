# Algorithms

Every rate limiting algorithm answers one question for each request: may it go
now? They differ in what they remember about earlier requests. That decides
how large a burst gets through, how much memory each key costs, and how a
client that was rejected gets back in. This page compares the five that API
limiters use, each set to the same limit per second.

## How each one decides

### Fixed window

- **Remembers:** one count for the current window, for example the current
  second.
- **Decides:** admits a request when the count plus its cost stays within the
  limit. The count starts again at zero at every window boundary, whatever
  happened just before it.
- **Burst:** a client that sends its full limit just before a boundary and
  again just after it gets twice the limit through within moments, at every
  boundary.
- **Memory:** one integer per key.
- **Used by:** Kong's open source rate-limiting plugin, which counts per
  calendar second, minute, hour, day, month and year.
- **Fits:** a quota bought per period ("10,000 calls this month"), where the
  period is the product, and limits where a doubled burst at a boundary does
  no harm.

### Sliding window log

- **Remembers:** the time of every admitted request in the last window.
- **Decides:** admits a request when the requests in the last window, plus
  this one, stay within the limit.
- **Burst:** the limit, never more. No span the length of one window ever
  holds more than the limit.
- **Memory:** up to one stored time per request the limit allows, so a limit
  of 1,000 per hour can store 1,000 times for each busy caller.
- **Fits:** low limits that must be exact, such as login attempts.

### Sliding window counter

- **Remembers:** two counts, the previous window's and the current window's.
- **Decides:** estimates the last window as the previous count, weighted by
  the share of the previous window that the last window still covers, plus the
  current count. It admits a request when the estimate plus this request stays
  within the limit. The estimate assumes the previous window's requests were
  spread evenly.
- **Burst:** the boundary burst of the fixed window is smoothed away. In the
  worst case, when the previous window's requests all came at its very end,
  one window-long span can hold up to twice the limit minus one.
- **Memory:** two integers per key.
- **Used by:** Cloudflare. Measured on about 400 million requests, it wrongly
  allowed or limited 0.003% of them.
- **Fits:** edge and shared-store limits that want close to exact counts for
  the price of two counters.

### Token bucket

- **Remembers:** the tokens in the bucket and when it was last refilled.
- **Decides:** the bucket refills at a steady rate up to its capacity. A
  request takes as many tokens as it costs and is admitted when there are
  enough.
- **Burst:** the capacity at once after a quiet spell, then the refill rate.
  Capacity and rate are separate settings, which matches how APIs document
  limits ("burst" and "sustained rate").
- **Memory:** two numbers per key.
- **Used by:** AWS API Gateway, and this kit's per-caller limit
  (`identity-limit-one-server`).
- **Fits:** per-caller limits in the app, requests of different cost, and a
  burst allowance stated as its own number.

### Leaky bucket (nginx `limit_req`)

- **Remembers:** an "excess" and when it last changed.
- **Decides:** each request adds 1 to the excess, and the excess leaks away at
  the rate. A request that would push the excess above the burst is rejected
  and changes nothing. With `nodelay`, admitted requests go at once; without
  it, requests inside the burst are delayed to the rate instead, which shapes
  traffic rather than only limiting it.
- **Burst:** burst + 1 at once, because the first request for a key starts the
  excess at 0.
- **Memory:** two numbers per key.
- **Same decisions as a token bucket:** with `nodelay` and a rate in whole
  requests per second, nginx made the same decision as a token bucket with
  capacity burst + 1 and the same refill rate for every request in this kit's
  simulated traffic. The two pictures are mirror images: a token bucket
  empties as requests arrive and refills, a leaky bucket fills and leaks.
- **Used by:** nginx.

## Side by side

For a limit of L per window, with a token bucket of capacity L refilling L per
window and nginx at a rate of L per window with a burst of L - 1:

| Algorithm | Remembers per key | Largest burst at once | Most in any span of one window | A rejected client gets back in |
|---|---|---|---|---|
| Fixed window | One count | 2L, straddling a boundary | 2L | All at once, at the next boundary |
| Sliding window log | Every admitted time in the window | L | L | One at a time, as each old request leaves the window |
| Sliding window counter | Two counts | L | 2L - 1 | Gradually, as the previous window's weight falls |
| Token bucket | Tokens and a time | L | 2L - 1 | One token every 1/L of a window |
| Leaky bucket (nginx) | Excess and a time | L | 2L - 1 | One request every 1/L of a window |

The last three share a worst case, but reach it only for a client that was
quiet just before. A fixed window gives its worst case to any client that
times its requests to the boundary, at every boundary.

## Choosing

- **At the edge:** use the algorithm the edge offers, and know which one it is.
  Where there is a choice, prefer a token bucket, leaky bucket or sliding
  window counter to a fixed window.
- **Per caller in the app:** a token bucket. One pair of numbers per key,
  exact integer arithmetic, a cost per request, and two settings that say what
  they mean.
- **Exact counts at low volume:** a sliding window log.
- **A quota for a billing period:** a counter per period (`quota-ledger`). It
  is a fixed window on purpose, because the customer buys a number per period.
- **Very many keys:** GCRA makes token bucket decisions from one stored time
  (see `gcra` in [coverage-map.md](coverage-map.md)).

## Watch them side by side

Choose a traffic pattern, then switch the view to 2 s around the time and drag
the time slider to read why each limiter admitted or rejected each request.

- **Bursts at window edges:** the fixed window admits twice its limit around
  every boundary. The log admits the limit. The other three admit a little
  more than the limit, spread out.
- **Steady, 1.5 times the limit:** every algorithm settles near the limit, but
  the fixed window admits in a clump at the start of each window and then
  rejects until the boundary.
- **Random bursts:** the token bucket and the leaky bucket admit exactly the
  same requests.

<!-- scene: algorithm-comparison -->

## Sources

- [nginx docs, ngx_http_limit_req_module, no date verifiable](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html): "leaky bucket", `burst`, `nodelay` and delayed requests.
- [nginx ngx_http_limit_req_module.c at release-1.31.8, 2026-10-21](https://github.com/nginx/nginx/blob/release-1.31.8/src/http/modules/ngx_http_limit_req_module.c#L436-L526): the excess arithmetic, the first request at 0, and a rejected request changing nothing.
- [AWS docs, API Gateway throttling, no date verifiable](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html): a token bucket with a burst and a rate.
- [Cloudflare blog, counting things, 2017-06-07](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/): the sliding window counter and its measured error (describes the 2017 system).
- [Kong timestamp.lua at 3.9.4, 2026-10-12](https://github.com/Kong/kong/blob/3.9.4/kong/tools/timestamp.lua#L46-L67) and [Kong rate-limiting handler.lua at 3.9.4, 2026-10-12](https://github.com/Kong/kong/blob/3.9.4/kong/plugins/rate-limiting/handler.lua#L88-L110): usage counted per calendar second, minute, hour, day, month and year.
