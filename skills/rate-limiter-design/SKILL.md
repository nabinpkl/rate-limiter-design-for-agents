---
name: rate-limiter-design
description: Design or audit rate limiting and quotas for an API. Use when adding a rate limiter, a per-IP or per-user limit, an API quota, an LLM token budget, or 429 handling, or when reviewing an existing limiter for bypasses, outages and billing errors. Covers where to limit (edge or app), keys, algorithms, shared stores, quotas, and failure behavior, with a coverage map of situations it lists but does not build.
---

# Rate limiter design

Start with [overview.md](overview.md): it separates per-IP limits, per-caller
limits and quotas, and lists the five steps and which are built.

The kit's guidance comes as priors with sources. Where the target system has a
reason to differ, follow the system and write the reason into the blueprint or
report in one line.

## Design mode

For a system that needs a limiter, or a change to one.

1. Read the target's code before asking anything: framework, how it is served
   and with how many workers or instances, deployment files, any CDN or gateway
   configuration, auth middleware, existing Redis or database clients, and any
   limiter already present.
2. Ask only the [intake questions](questions.md) the code did not answer, at
   most eight. An answer the owner does not know takes the kit's default, marked
   as such.
3. Map the answers to steps and to [coverage map](coverage-map.md) entries
   using the "Leads to" column.
4. For each matched step that has a step file under `steps/`, adapt its
   blueprint to the system. Apply every check of class `standing-bypass`,
   `blocks-legitimate-callers` and `wrong-charge` from that step and from
   [common-checks.md](common-checks.md), and the `concurrency-slip` and
   `scale-or-attack-only` checks whose conditions the answers meet. List the
   rest under "Revisit when" with their conditions. Classes are defined in
   [failure-classes.md](failure-classes.md).
5. For a matched step without a step file, and for each matched coverage map
   entry, write that the kit does not cover it, quote the entry, and apply the
   built parts its Reuse line names. Do not invent a design and present it as
   the kit's.
6. Set each limit's number with [choosing-the-numbers.md](choosing-the-numbers.md).
   When the step leaves the algorithm open (an edge product's choice, a
   different limiter library), choose it with [algorithms.md](algorithms.md).
7. Write the blueprint with [blueprint-template.md](blueprint-template.md),
   including each limit's overshoot bound.

## Audit mode

For a system that already limits requests.

1. Read the code and infer which steps apply, as design mode does, asking only
   what the code cannot show.
2. Read the actual defaults of every limiter library or proxy in use: where its
   state lives (process memory or a shared store), what it does when the store
   fails, its store timeout, how it finds the client address and which proxies
   it trusts, its rejection status and headers, and whether it waits or rejects.
   A configured limiter often misses checks through its defaults alone.
3. Give every must-have of the matched steps, and every common check, one
   verdict: met, missed, not applicable, or cannot verify from the code. A
   check configured outside the repository (a CDN rule, a cloud firewall) is
   "cannot verify", with the question to ask the owner.
4. Sort findings by class, most severe first, and say which of the seven
   invariants hold. A missed `scale-or-attack-only` check on a system below its
   condition is "not needed yet", with the condition.
5. List coverage map entries that match the system and that no code handles.
6. Write the report with [blueprint-template.md](blueprint-template.md).

## Mistakes to avoid

- Do not key a limit on anything the caller can choose: a raw header, an
  unverified API key, the leftmost `X-Forwarded-For` entry.
- Do not put a paid allowance in a rate limiter's store or at the edge; it
  belongs in a durable ledger.
- Do not report a check as met because a library is configured. Read what the
  library does by default.
