# ADR 0002: Shared test vectors with integer arithmetic

Status: proposed, 2026-11-15

## Context

The token bucket runs in three places: Python in the reference app, Lua inside
Redis, and TypeScript in the site, which runs in a browser without a server.
Three implementations of one algorithm drift unless something checks them
against each other. Floating-point arithmetic gives different results at
boundaries in the three languages.

## Decision

`vectors/<algorithm>.json` has cases made of operations with explicit times in
whole milliseconds, costs, and expected results. Every implementation is a
pure function of state, time and cost, uses integers only (tokens in
thousandths of a token), and runs every case in its own test suite: pytest for
Python and Lua, Node's built-in test runner for TypeScript. The Lua script is
tested inside a running Redis and takes the time as an argument only when
loaded with a test flag.

## Consequences

- A change to an algorithm starts with a vector case, and every test suite
  fails until every implementation agrees.
- The test flag is the one difference between the tested script and the
  production script, and it changes only where the time comes from.
- Limits are expressed as whole tokens per period, which integer arithmetic
  requires.
