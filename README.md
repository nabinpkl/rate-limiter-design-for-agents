# rate-limiter-design-for-agents

A guided design kit for rate limiting and quotas. For any API it answers three
questions: which limiter does this system need, where should it run, and what
must it get right?

The kit builds the five most common situations completely and lists every
other known situation in one place, with what it changes. An agent or a person
whose case is not built finds that out from the list, with the considerations
that apply.

The kit is used in three ways:

1. **As an agent skill.** An agent working in another codebase loads
   `skills/rate-limiter-design/SKILL.md`. In design mode the skill asks up to
   eight intake questions, maps the answers to path steps and listed
   situations, and writes a blueprint. In audit mode it checks an existing
   limiter against each step's must-haves.
2. **As a system design deep dive.** The five path steps, read in order, go
   from one API behind a CDN to a distributed limiter, quotas and LLM token
   budgets.
3. **As a visualizer.** The site has an interactive scene for each step: a
   fixed window admitting twice its limit, four workers each keeping their
   own count, a store outage under three behaviors, and others.

A reference implementation (FastAPI, Redis, Postgres and nginx in Docker
Compose) runs each step and produces the measured numbers the steps quote.

## Status

Planning. The [coverage map](skills/rate-limiter-design/coverage-map.md) is
written. The rest of the skill, `site/`, `vectors/` and `reference/` do not
exist yet; the build order is in [docs/plans/v0.md](docs/plans/v0.md).

## Three separate problems

Most rate limiting mistakes come from treating three different problems as one.

| | IP rate limit | Per-identity rate limit | Quota |
|---|---|---|---|
| Question it answers | Is this source flooding us? | Is this caller going too fast right now? | Has this account used what it paid for? |
| Protects | The server | Fairness between callers | The plan the customer bought |
| Window | Seconds | Seconds to minutes | Day, month, billing period |
| Key | IP address, before authentication | Verified API key or account | Tenant or account |
| If its state is lost | Nothing of value is lost | A few seconds of counting reset | A billing error |
| Where it runs | CDN, WAF or gateway | App with Redis | App with a database ledger |

## The path

| Step | Situation |
|---|---|
| `ip-limit-at-the-edge` | One API. The edge rejects floods by IP before the app runs. Shared office and carrier IPs, IPv6, forwarded headers, direct access to the origin. |
| `identity-limit-one-server` | Limits per API key or account on one server with several workers or threads. |
| `distributed-limit` | Several instances or several APIs sharing limits through Redis, and what happens when Redis is slow or down. |
| `quota-ledger` | Rate limit against quota. A durable ledger, with hard and soft quotas. |
| `llm-token-budget` | Requests whose cost is known only after the response. |

## Situations listed but not built

The coverage map has an entry for each of these, among others: login and
one-time codes, expensive endpoints, calls out to a rate-limited provider,
organizations with many users, serverless functions, Kubernetes, several
regions, one very large caller, one very popular resource, and load shedding.

## The agent pathway

```
intake questions   ->  path steps and        ->  blueprint            ->  audit
what is protected,     listed situations         key, layer,              each must-have:
who calls, window,     `identity-limit-one-server` + `quota-ledger`, plus             algorithm, store,        met, missed,
cost, runtime,         "login is listed,         outage behavior,         not applicable,
scale                  not built"                response, metrics        cannot verify
```

## The skill in another project

Once v0 exists, the skill folder is self-contained: copy or symlink
`skills/rate-limiter-design/` into a project's `.agents/skills/` or
`.claude/skills/`, or into `~/.claude/skills/`, then ask the agent to design a
new limiter or audit an existing one. The folder links to nothing in this
repository; where a prior rests on outside evidence, it links to the primary
source.

## Documents

- [PRD.md](PRD.md): the problem, v0 scope, what comes after, success criteria.
- [SPEC.md](SPEC.md): the design of each step, the skill, the vectors, the
  site and the reference implementation.
- [coverage-map.md](skills/rate-limiter-design/coverage-map.md): every known
  situation and its status.
- [AGENTS.md](AGENTS.md): conventions for working in this repository.
- [docs/adr/](docs/adr/): decisions, one per file.
- [docs/plans/](docs/plans/): build plans.
