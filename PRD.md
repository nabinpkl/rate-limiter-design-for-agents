# PRD: rate-limiter-design-for-agents

Status: draft 2, 2026-11-15. Draft 2 cuts v0 to a five-step path and adds the
coverage map.

This document has intent and scope. The technical design is in
[SPEC.md](SPEC.md).

## Problem

Every new API reaches the same point: it needs rate limiting, and the design is
redone from memory. The same failures repeat across projects:

- an in-memory limiter run under several workers, which multiplies the limit
  by the worker count;
- every request keyed by the load balancer's IP, so all users share one
  bucket;
- a limiter keyed on an unverified header, which gives every random value a
  fresh bucket;
- a monthly quota kept only in Redis, so a failover changes what customers
  are billed;
- "we have Kubernetes autoscaling" offered as a replacement for a limiter,
  when autoscaling adds capacity for an abusive caller instead of blocking it.

A second problem appears as soon as someone tries to write the design down:
the situations multiply. Login endpoints, serverless functions, one very large
customer, several regions and LLM costs each change the design, and their
combinations are too many to build. A kit that covers a few and is silent
about the rest leaves an agent guessing whether its situation is covered.

## Approach

1. **A path, built completely.** Five steps in the order most systems meet
   them. Each step is finished end to end before the next one starts.
2. **A coverage map for everything else.** Every other known situation gets a
   short entry: when it applies, what it changes, and which built parts still
   apply. "Known and deliberately not built" is recorded, so an agent can say
   so instead of guessing, and the entry is the starting point when the
   situation is built later.

## Users

1. **A coding agent designing for another system.** It loads the skill, asks
   the intake questions, and writes a blueprint into that project.
2. **A coding agent auditing an existing limiter.** It reports each must-have
   as met, missed, not applicable or not verifiable from the code.
3. **A person learning the topic.** The person reads the path on the site and
   uses the scenes to see how the designs behave.
4. **The owner, starting the next project.** The owner's backends are Python
   services and the frontends are Next.js on Vercel.

## v0 scope

### The five path steps

| Step | Situation |
|---|---|
| P1 `ip-limit-at-the-edge` | One API. The edge rejects floods by IP. Why the app should not, and the problems with IPs: shared addresses, IPv6, forwarded headers, direct access to the origin. |
| P2 `identity-limit-one-server` | Limits per API key or account on one server. Verified identity, atomic counting across workers and threads, plan tiers, weighted cost. |
| P3 `distributed-limit` | Several instances or several APIs. Redis as a dependency: one clock, timeouts, store outages, eviction, several limits on one request. |
| P4 `quota-ledger` | Rate limit against quota. A durable ledger, hard and soft quotas, retries charged once. |
| P5 `llm-token-budget` | Cost known only after the response. Token rate and token quota, the overshoot bound, streams. |

Each step delivers six pieces: the step file with numbered must-haves, test
vectors for any new algorithm, reference code, a measured run, a scene on the
site, and a trap fixture for the audit.

### Around the steps

- The coverage map (written; see
  [coverage-map.md](skills/rate-limiter-design/coverage-map.md)).
- The skill: `SKILL.md` with design and audit modes, the eight intake
  questions, the common checks, the method for choosing the numbers, and the
  blueprint template.
- The site: Next.js on Vercel, one page per step with its scenes, and the
  coverage map as a page.
- The reference implementation: FastAPI, Redis, Postgres and nginx in Docker
  Compose.

## After v0

Listed entries are built in the order the coverage map gives them. The first
candidates are:

1. `login-otp-reset`;
2. `expensive-endpoints`;
3. `outbound-third-party`;
4. `serverless-functions`, as a worked example on Vercel;
5. `kubernetes`, as one worked gateway example;
6. `hot-key`, with token leases.

An entry is promoted to a path step only with all six pieces.

## Non-goals

- Invoicing and payment. The ledger stops at "used and limit".
- Network-layer DDoS mitigation and bot detection.
- Reference code in languages other than Python (the site's simulation is
  TypeScript).
- A design for every combination of situations. The coverage map names each
  situation; it does not design each one.

## Success criteria for v0

1. Design mode, run by an agent that has only the skill folder and a sample
   app description, produces a blueprint with every section of the template
   after eight questions or fewer.
2. Design mode on a sample that includes a listed situation (a login
   endpoint) states that the kit does not cover it and quotes the coverage
   map entry.
3. Audit mode on `reference/traps/` reports every trap fixture with file and
   line, and reports the edge configuration as not verifiable from the code.
4. The Python, Lua and TypeScript token buckets pass the same vector files.
5. Each step's measured run meets the bound stated in its step file, and the
   numbers in the step file come from that run.
6. Each scene renders at phone and desktop widths in light and dark themes
   without overlap or horizontal scroll.

## Open questions

1. How other projects install the skill: copy or symlink for now, a plugin if
   copies drift.
2. Publishing the site to Vercel makes it public. It is deployed only when
   the owner says so.
