# ADR 0004: A path of complete steps and a coverage map

Status: proposed, 2026-11-15

## Context

The first draft planned seven scenarios, six algorithms, a guide, a visualizer
and a reference app, built in layers. The skill, which is the reusable part,
would have arrived fifth. The situations that change a limiter's design
(login endpoints, serverless, one very large caller, several regions, LLM
cost) combine into more cases than can be built, and a kit that is silent
about a case leaves an agent guessing whether the case is covered.

## Decision

1. v0 builds five path steps in the order most systems meet them: IP limit at
   the edge, identity limit on one server, distributed limit, quota ledger,
   LLM token budget.
2. A step is finished only with six pieces: step file with numbered
   must-haves, vectors, reference code, a measured run, a scene, a trap
   fixture.
3. Every other known situation has an entry in
   `skills/rate-limiter-design/coverage-map.md` with three fields: when it
   applies, what it changes, and which built parts still apply.
4. A blueprint or audit that meets a listed situation says the kit does not
   cover it and quotes the entry.

## Consequences

- Each finished step is usable before the others exist.
- Login, expensive endpoints and outbound calls, which the first draft
  planned to build, are listed entries until promoted.
- The coverage map must be updated whenever a new situation comes up, or it
  stops being the complete list.
