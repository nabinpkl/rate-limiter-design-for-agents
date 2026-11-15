# PRD: rate-limiter-design-for-agents

Status: draft, 2026-11-15. The v0 scope below is waiting for the owner's
approval before the build starts.

This document holds intent and scope. The technical design for everything
named here is in [SPEC.md](SPEC.md).

## Problem

Every new API reaches the same point: it needs rate limiting, and the design is
redone from memory. The recurring failures are known and repeat across
projects:

- an in-memory limiter run under several workers, which multiplies the real
  limit by the worker count;
- every request keyed by the load balancer's IP, so all users share one bucket;
- a monthly quota kept only in Redis, so a failover changes what customers are
  billed;
- a login limiter that locks accounts, which lets an attacker lock out any user
  they can name;
- "we have Kubernetes autoscaling" offered as a replacement for a limiter, when
  autoscaling raises the cost of abuse instead of blocking it.

An agent designing for a new system has the same gaps unless it is given a
structured path: the questions to ask, the scenario each answer leads to, and
the must-haves for that scenario.

## Readers and users

1. **A coding agent designing for another system.** It loads the skill, asks
   the intake questions, and writes a blueprint into that project.
2. **A coding agent auditing an existing limiter.** It loads the same skill in
   audit mode and reports which must-haves are met, missed or not applicable,
   with file and line evidence.
3. **An engineer learning the topic.** The engineer reads the guide and uses
   the visualizer to see how the algorithms differ.
4. **The owner, starting the next project.** The owner skips the research and
   starts from a blueprint.

## Goals

1. An agent with no prior context produces an adoptable blueprint for a new
   system in one session, asking no more than eight intake questions.
2. Audit mode finds the known traps in an existing implementation and cites
   the code for each.
3. A reader sees, in the visualizer, how each algorithm treats the same
   traffic, without running anything locally.
4. Every number the guide quotes comes from the reference implementation's
   load test or the shared test vectors, not from memory.

## v0 scope

### Skill and scenario catalog

- `SKILL.md` with two modes, design and audit.
- The intake question set, with the branch each answer takes.
- Seven scenarios, S1 to S7, each with signals, blueprint, numbered
  must-haves, trade-offs, traps and the scenarios it combines with:
  1. S1 public, unauthenticated endpoints;
  2. S2 authenticated API with plan tiers;
  3. S3 usage quotas per billing period;
  4. S4 login, OTP and password reset;
  5. S5 expensive endpoints;
  6. S6 LLM-backed endpoints with token budgets;
  7. S7 calls out to a third-party API with its own limit.
- One file per algorithm: fixed window, sliding window log, sliding window
  counter, token bucket, leaky bucket (as a queue), concurrency limit.
- An audit checklist built from the scenarios' must-haves.
- A blueprint output template, so blueprints from different projects have the
  same sections.

### Guide

Chapters for a human reader:

1. three problems: IP rate limit, per-user rate limit, quota;
2. the algorithms, each linked to its visualizer scene;
3. keys and identity: client IP behind proxies, IPv6 prefixes, API keys,
   tenants;
4. quotas as a ledger;
5. scaling stages from one process to Redis Cluster;
6. Docker, Kubernetes and the gateway: where each layer runs.

### Visualizer

- A static page with no build step and light, dark and system themes.
- The five request-rate algorithms (fixed window, sliding window log, sliding
  window counter, token bucket, leaky bucket) run side by side on one traffic
  pattern.
- Traffic patterns: steady, burst, window-edge burst, ramp, seeded random.
- Scenes: algorithms compared, the window-edge double, the multi-worker trap,
  weighted cost.
- Each scene addressable by URL, so the guide and blueprints can link to it.

### Reference implementation

- FastAPI app, Redis and Postgres in Docker Compose.
- Endpoints for S1, S2, S3, S4 and S5.
- A token bucket in-process and in Redis (Lua), both checked against the same
  test vectors as the visualizer.
- A Postgres quota ledger that counts successful requests.
- A load test that shows the multi-worker trap (in-process limiter, four
  workers) and the Redis fix, and reports the numbers.

## v1 scope

- S8 multi-tenant fairness: limits per organization and per user, with
  priority between them.
- Multi-region budgets: a share of the limit per region, with asynchronous
  counter sync and a stated overshoot bound.
- Token leases for hot keys at large scale, in the reference implementation
  and as a visualizer scene that shows the overshoot.
- GCRA as a seventh algorithm.
- Load shedding based on server health, as a separate concern from caller
  limits.
- One worked gateway example: Envoy Gateway `BackendTrafficPolicy` on
  Kubernetes, local plus global.
- Reference endpoints for S6 and S7 against fake upstreams.
- A sample application with seeded traps, used to test audit mode on every
  change to the catalog.
- Packaging the skill as an installable plugin.

## Non-goals

These are product decisions. The technical reasons and the topics left out on
purpose are in [SPEC.md](SPEC.md#deliberately-omitted).

- Billing and invoicing. The ledger stops at "used and limit".
- Network-layer DDoS mitigation and bot detection.
- Reference implementations in languages other than Python.

## Success criteria for v0

1. Design-mode dry run: given a sample app description, the skill produces a
   blueprint covering every section of the blueprint template, after eight
   questions or fewer.
2. Audit-mode dry run: given code containing the five traps listed under
   Problem, the audit reports all five with file and line.
3. The Python, Lua and JavaScript token buckets pass the same vector file.
4. The load test shows the in-process limiter at four workers admitting about
   four times its limit, and the Redis limiter admitting within its limit plus
   one burst.
5. The visualizer renders each scene at phone and desktop widths in light and
   dark themes without overlap or horizontal scroll.

## Open questions

1. Install path for other projects: copy or symlink in v0. A plugin in v1 if
   copying turns out to drift.
2. Whether the blueprint the skill writes goes to the target project's
   `docs/` folder or to a location the target's AGENTS.md names. Default:
   follow the target's AGENTS.md, else `docs/rate-limiting.md`.
