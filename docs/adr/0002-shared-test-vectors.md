# ADR 0002: Shared test vectors keep three implementations in agreement

Status: proposed, 2026-11-15

## Context

The algorithms run in three places: Python in the reference app, Lua inside
Redis, and JavaScript in the visualizer, which must run in a browser without a
server. Three implementations of one algorithm drift unless something checks
them against each other.

## Decision

`vectors/<algorithm>.json` holds cases with explicit times in milliseconds,
costs and expected results. Every implementation is a pure function of state,
time and cost, and each implementation's test suite runs every case in the
file. The Lua script is tested against a real Redis by passing the time as an
argument in test mode only.

## Consequences

- A change to an algorithm starts with a vector case, and all three test suites
  fail until all three implementations agree.
- The Lua script needs a test-only path for an injected time, because
  production reads Redis `TIME`. That path is the one difference between test
  and production, and it is limited to the time source.
