# Rate limiting and quota design, from one API to many

This kit answers three questions for any API: what to limit, where to limit
it, and which algorithm and store to use. It does that as a path of five steps,
each built and measured, and a coverage map of the situations it lists but does
not build. Coding agents use it to design a new limiter or audit an existing
one; people read the same files as a deep dive, with simulations of how each
limiter behaves.

## Three different problems

Rate limits per IP, rate limits per caller, and quotas look alike and are not.

| | Limit per IP | Limit per caller | Quota per account |
|---|---|---|---|
| Question it answers | Is this source flooding us? | Is this caller going too fast right now? | Has this account used what it paid for? |
| Window | Seconds | Seconds to minutes | Day, month, billing period |
| Key | Client address, before authentication | API key or user, after authentication | Tenant or account |
| Losing the state | Harmless | Harmless: a few seconds of counting reset | A billing error |
| Accuracy needed | Approximate | Approximate | Exact, with a record of each charge |
| Where it runs | The edge: CDN, WAF, gateway | App middleware with a shared store | App with a durable database |

## The path

| Order | Step | Situation | Status |
|---|---|---|---|
| 1 | `ip-limit-at-the-edge` | One API, anonymous or mixed traffic, floods from one source | Built |
| 2 | `identity-limit-one-server` | Callers with API keys or accounts, one server with several workers | Designed, not yet built |
| 3 | `distributed-limit` | Several instances or several APIs sharing a limit | Designed, not yet built |
| 4 | `quota-ledger` | An allowance per billing period, hard or soft | Designed, not yet built |
| 5 | `llm-token-budget` | Requests whose cost is known only after the response | Designed, not yet built |

A built step has a step file under `steps/` with its blueprint, must-haves,
traps, a measured result and simulations. A step that is designed but not
built has no step file yet: a design that reaches one should say the kit's
guidance for it is not yet available in this folder, and apply the coverage map
and the common checks.

Everything else that comes up in rate limiting (login and one-time codes,
outbound calls to a provider, serverless, Kubernetes, multiple regions, hot
keys, and more) is in the [coverage map](coverage-map.md), each entry with what
it changes and which built parts still apply.

## Files

- [SKILL.md](SKILL.md): the procedures for design mode and audit mode.
- [questions.md](questions.md): the intake questions.
- [failure-classes.md](failure-classes.md): how a missed check fails, and the seven invariants.
- [common-checks.md](common-checks.md): checks that apply to every step.
- [choosing-the-numbers.md](choosing-the-numbers.md): where each limit's number comes from.
- [algorithms.md](algorithms.md): how the five common algorithms decide, and which to choose.
- [blueprint-template.md](blueprint-template.md): the output formats.
- [coverage-map.md](coverage-map.md): every known situation and how far the kit covers it.
- `steps/`: one file per built step.
