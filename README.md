# rate-limiter-design-for-agents

A guided design kit for rate limiting and quotas. For any API it answers three
questions: which limiter does this system need, where should it run, and what
must it get right?

The kit is meant to be used in three ways:

1. **As an agent skill.** An agent working in another codebase loads
   `skills/rate-limiter-design/SKILL.md`. The skill asks a short set of intake
   questions, maps the answers to one or more scenarios from its catalog, and
   writes a blueprint the team can adopt. In audit mode the same skill reviews
   an existing limiter against the scenario's must-have list.
2. **As a system design deep dive.** `guide/` walks from a single process to a
   distributed limiter: the algorithms, the choice of key (IP, user, tenant),
   quotas, scaling stages, and where Docker and Kubernetes fit.
3. **As a visualizer.** `viz/` runs the algorithms side by side on the same
   traffic, so the differences are visible: how each handles a burst, the
   fixed window letting through twice its limit at a window edge, and four
   workers each keeping their own counter.

A reference implementation in `reference/` (FastAPI, Redis, Postgres, Docker
Compose) runs the blueprints and produces the measured numbers the guide
quotes.

## Status

The project is at the planning stage. The scope for v0 and v1 is in
[PRD.md](PRD.md) and the technical design is in [SPEC.md](SPEC.md). The
folders `skills/`, `guide/`, `viz/` and `reference/` do not exist yet; the
build order is in [docs/plans/v0.md](docs/plans/v0.md).

## Three separate problems

Most rate limiting mistakes come from treating three different problems as one.
The kit separates them first, because each one leads to a different design.

| | IP rate limit | Per-user rate limit | Quota |
|---|---|---|---|
| Question it answers | Is this source flooding us? | Is this caller going too fast right now? | Has this account used what it paid for? |
| Window | Seconds | Seconds to minutes | Day, month, billing period |
| Key | IP address, before authentication | API key or user, after authentication | Tenant or account |
| If its state is lost | Nothing of value is lost | A few seconds of counting reset | A billing error |
| Where it runs | CDN, WAF or gateway | App middleware with Redis | App code with a database ledger |
| Built or configured | Configured | A library or a small script | Written: it is business logic |

## The agent pathway

```
intake questions        ->  scenarios            ->  blueprint             ->  must-have list
what is protected,          S1 public API,           key, layer, algorithm,     each item is
who calls, the window,      S3 monthly quota,        store, fail mode,          checkable; audit
cost per request,           S4 login endpoints,      response headers,          mode checks an
topology, existing infra    ...                      metrics                    existing system
```

One system often matches several scenarios. A typical SaaS API matches S1 at
the edge, S2 in the app and S3 for billing, and the blueprint combines them in
request order.

## Scenarios planned for v0

| ID | Scenario | What it protects |
|---|---|---|
| S1 | Public, unauthenticated endpoints | The service, from floods and scraping |
| S2 | Authenticated API with plan tiers | Fairness between callers |
| S3 | Usage quotas per billing period | Revenue and the plan contract |
| S4 | Login, OTP and password reset | Accounts, from credential guessing |
| S5 | Expensive endpoints (exports, reports) | Workers and the database, from heavy requests |
| S6 | LLM-backed endpoints with token budgets | Upstream spend, where cost is known only after the call |
| S7 | Calls out to a third-party API with its own limit | The integration, from the provider's 429s and bans |

[PRD.md](PRD.md) lists what moves to v1, including multi-tenant fairness,
multi-region budgets and load shedding.

## The skill in another project

Once v0 exists, the skill folder is self-contained: copy or symlink
`skills/rate-limiter-design/` into a project's `.claude/skills/` or into
`~/.claude/skills/`, then ask the agent to design or audit rate limiting.

## Documents

- [PRD.md](PRD.md): who the kit is for, v0 and v1 scope, success criteria.
- [SPEC.md](SPEC.md): the scenario format, the intake questions, the
  algorithms, the visualizer, the reference implementation, and what was
  deliberately left out.
- [AGENTS.md](AGENTS.md): conventions for working in this repository.
- [docs/adr/](docs/adr/): decisions that shape the design, one per file.
- [docs/plans/](docs/plans/): build plans.
