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

One of five steps is built: `ip-limit-at-the-edge`, with its step file, test
vectors, reference code, a measured run, two scenes on the site and five trap
fixtures. The other four steps are designed in [SPEC.md](SPEC.md) and listed in
the skill's coverage map. The build order is in [docs/plans/v0.md](docs/plans/v0.md).

## What the kit says

The three problems (per-IP limits, per-caller limits and quotas), the path of
five steps and their status are in
[skills/rate-limiter-design/overview.md](skills/rate-limiter-design/overview.md).
Every situation the kit lists but does not build is in the
[coverage map](skills/rate-limiter-design/coverage-map.md).

## Running it

Needs `just`, uv, pnpm, Node 24 and Docker.

```bash
just test            # Python reference, edge key functions, site simulations
just check           # tests, type checks, lint and a production build of the site
just dev             # nginx edge on http://localhost:8080 in front of the reference api
just site            # the site on http://localhost:3000
just measure-edge    # the ip-limit-at-the-edge measured run (about 70 seconds)
```

## The skill in another project

The skill folder is self-contained: copy or symlink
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
