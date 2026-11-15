# ADR 0003: The reference implementation writes its own token bucket

Status: proposed, 2026-11-15

## Context

The Python `limits` library provides fixed window, moving window and sliding
window counter strategies on Redis. The reference implementation needs a
weighted token bucket (S2, S5, S6), and part of its job is to show the
mechanism a reader would otherwise take on trust.

## Decision

The reference implementation contains its own token bucket in Python and in
Lua. Blueprints still recommend `limits` for uniform-cost window limits in
production, where the library's maintenance is checked at adoption time.

## Consequences

- The reference carries one Lua script that it must test and maintain.
- The guide states both paths, so a reader does not take the reference code as
  a recommendation to write their own limiter for every case.
