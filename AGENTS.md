# AGENTS.md

Conventions for working in this repository. What the project is: [README.md](README.md).
Scope: [PRD.md](PRD.md). Design: [SPEC.md](SPEC.md).

## Commands

All tasks run through the `justfile`. `just` lists them. Recipes are added in
the same change as the code they run; v0 code does not exist yet, so the list
is empty apart from `default`.

## Single sources

- Scenarios, algorithms, intake questions, the audit checklist and the
  blueprint template live only in `skills/rate-limiter-design/`
  ([ADR 0001](docs/adr/0001-catalog-lives-inside-the-skill.md)). The guide and
  the visualizer link to them and never restate them.
- Algorithm behavior is defined by `vectors/*.json`
  ([ADR 0002](docs/adr/0002-shared-test-vectors.md)). A change to an algorithm
  starts with a new or changed vector case, then the Python, Lua and
  JavaScript implementations are updated until all three pass.
- Numbers quoted in the guide come from the reference load test or the vectors.
  A quoted number names the run or the case it came from.

## New scenarios

1. Copy the section order from SPEC.md section 2.3 into
   `skills/rate-limiter-design/scenarios/sN-<name>.md`.
2. Give every must-have an ID (`SN-M1`, `SN-M2`) and add each one to
   `audit-checklist.md` in the same change.
3. Add the scenario's routing to `questions.md`.
4. Add a row to the scenario table in README.md.

## Writing

- Files in `skills/` are read by agents in other projects that have none of
  this repository's context. Every reference must resolve from the file
  itself: no "as discussed", no links to chat, no paths outside the skill
  folder.
- No em dashes. Use colons, commas or parentheses.
- Headings are noun phrases.

## Code

- Python: package `ratelimit_ref` under `reference/src/`, absolute imports,
  pytest under `reference/tests/`.
- Every limit, URL, port and threshold goes through `settings.py`.
- Algorithms are pure functions of state, time and cost. Time is passed in,
  never read inside the algorithm.
- The visualizer has no build step and no dependencies.
- Light, dark and system themes in any UI.

## Decisions

A load-bearing decision gets a new numbered file in `docs/adr/`. An accepted
ADR is not edited; a later ADR supersedes it.
