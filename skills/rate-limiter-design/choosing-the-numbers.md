# Choosing the numbers

Every limit needs a recorded reason (common check
`recorded-reason-for-each-limit`). This is the method. A number that cannot be
derived this way is marked as a guess in the blueprint, with the date it will be
reviewed.

## Three numbers, three sources

1. **The server-side ceiling** comes from measured capacity: the request rate at
   which the service's latency or error rate leaves its target, measured by a
   load test against the real deployment. The sum of what all callers may send
   at once should stay below it, or a capacity limit is needed on top
   (coverage map entry [`noisy-tenant-fairness`](coverage-map.md#noisy-tenant-fairness)).
2. **The per-caller rate** comes from the observed distribution of real
   callers: take the 99th percentile of requests per minute per caller over a
   few normal weeks, and set the limit well above it (two to five times). A
   limit at the 99th percentile rejects one caller in a hundred on a normal day.
3. **The burst capacity** comes from the largest legitimate burst: a page load
   that fires many requests at once, a mobile app syncing after being offline,
   a batch job starting. Measure it from logs, or count the requests one page
   or job makes.

## A new API without traffic

Use the step's defaults, run the limit in log-only mode (common check
`log-only-rollout`), and replace the defaults with measured numbers once the
would-reject log has a few weeks of data.

## Per IP versus per identity

A per-IP limit has to admit a shared address: an office, a school or a mobile
carrier's NAT can put hundreds of people behind one IPv4 address. Size it for
the busiest shared address seen in logs, not for one person, and keep the
strict number for the per-identity limit.

## The record for each limit

For each limit: the number, which of the three sources it came from, the data
and date it was taken from, and when it will be reviewed. The blueprint
template has a table for this.
