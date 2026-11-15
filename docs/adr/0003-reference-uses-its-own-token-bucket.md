# ADR 0003: The reference implementation writes its own token bucket

Status: proposed, 2026-11-15

## Context

The Python `limits` library provides fixed window, moving window and sliding
window counter strategies on Redis, and does not provide a token bucket. The
reference implementation needs a token bucket with weighted cost (path steps
`identity-limit-one-server` and `distributed-limit`) and one whose balance can go below zero (`llm-token-budget`). Part of the
reference's job is to show the mechanism a reader would otherwise take on
trust.

## Decision

The reference implementation has its own token bucket in Python and in Lua.
Blueprints recommend `limits` for window limits where every request costs the
same, with the library's maintenance checked when it is adopted.

## Consequences

- The reference has one Lua script to test and maintain.
- The `identity-limit-one-server` step file describes both options, so a reader does not take the
  reference code as advice to write a limiter for every case.
