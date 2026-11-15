# AGENTS.md

Conventions for working in this repository. What the project is: [README.md](README.md).
Scope: [PRD.md](PRD.md). Design: [SPEC.md](SPEC.md).

## Commands

All tasks run through the `justfile`. `just` lists them. Recipes are added in
the same change as the code they run.

## Single sources

- Path steps, the coverage map, intake questions, common checks and the
  blueprint template live only in `skills/rate-limiter-design/`
  ([ADR 0001](docs/adr/0001-catalog-lives-inside-the-skill.md)). The site
  renders those files and never restates them.
- Algorithm behavior is defined by `vectors/*.json`
  ([ADR 0002](docs/adr/0002-shared-test-vectors.md)). A change to an algorithm
  starts with a vector case, then every implementation is updated until all
  pass. Arithmetic is integer only.
- A number quoted in a step file comes from that step's measured run, and the
  step file gives the justfile recipe that reproduces it.

## Path steps and listed situations

- A path step is finished only with all six pieces: step file, vectors,
  reference code, measured run, scene, trap fixture
  ([ADR 0004](docs/adr/0004-path-of-slices-and-coverage-map.md)).
- A situation that comes up and is not built gets an entry in
  `coverage-map.md` (When, Changes, Reuse) in the same change. It is not
  built thinly and not left unrecorded.
- Promoting a listed entry to a step: write the step file, give every
  must-have an ID (`<slug>-M1`), move the entry to the map's built table, and add
  the routing to `questions.md`.

## Writing

- Files in `skills/` are read by agents in other projects that have none of
  this repository's context. Every reference resolves from the skill folder:
  no "as discussed", no links to chat, no paths outside the folder.
- No bare short IDs. A step, situation or check is referred to by its unique
  slug (`quota-ledger`), never by a code such as "P4". Order is shown by
  table or list order.
- No em dashes. Use colons, commas or parentheses.
- Headings are noun phrases.

## Code

- Python: package `ratelimit_ref` under `reference/src/`, absolute imports,
  pytest under `reference/tests/`.
- Every limit, URL, port, timeout and threshold goes through `settings.py`.
- Algorithms are pure functions of state, time and cost. Time is passed in.
- Site: `site/sim/` has no framework imports and is tested with Node's
  built-in test runner. Light, dark and system themes.
- The site is deployed only when the owner says so.

## Decisions

A load-bearing decision gets a new numbered file in `docs/adr/`. An accepted
ADR is not edited; a later ADR supersedes it.
