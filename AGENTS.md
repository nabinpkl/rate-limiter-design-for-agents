# AGENTS.md

Conventions for working in this repository. What the project is: [README.md](README.md).
Scope: [PRD.md](PRD.md). Design: [SPEC.md](SPEC.md).

## Commands

All tasks run through the `justfile`. `just` lists them. Recipes are added in
the same change as the code they run.

- `just test`: pytest for `reference/`, Node's test runner for the edge key
  functions and for `site/sim/`.
- `just check`: the tests, then route type generation, `tsc`, ESLint and a
  production build of the site.
- `just dev` / `just down`: the reference stack in Docker Compose.
- `just measure-edge`: the `ip-limit-at-the-edge` measured run; it rewrites
  `reference/loadtest/results/ip-limit-at-the-edge.json`, and the step file's
  numbers are copied from that file.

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
  `coverage-map.md` (When, Changes, Reuse, and Sources where a claim rests on outside evidence) in the same change. It is not
  built thinly and not left unrecorded.
- Every must-have and common check has one failure class from SPEC.md
  section 3.6. A check that joins a part needed at any scale with a
  refinement is split into two checks.
- Promoting a listed entry to a step: write the step file, give every
  must-have its own slug (`<step-slug>/<must-have-slug>`), move the entry to the map's built table, and add
  the routing to `questions.md`.

## Writing

- Files in `skills/` are read by agents in other projects that have none of
  this repository's context. Every reference resolves from the skill folder:
  no "as discussed", no links to chat, no paths outside the folder. The skill
  never links to this repository's `docs/` (research, plans, ADRs), the SPEC
  or the PRD; those are for working on the kit.
- A prior in a skill file that rests on outside evidence cites the primary
  source directly (URL and published date, or "no date verifiable"), never
  `docs/research/`. `docs/research/` holds the full findings for this
  repository's own use; a prior moves into the skill with its source links.
- No codes or numbers as names. A step, situation, must-have or check is
  referred to by a slug that says what it is (`quota-ledger`,
  `rejections-not-cached`), never by a code such as "P4" or "common-1". Order is shown by
  table or list order.
- No em dashes. Use colons, commas or parentheses.
- Headings are noun phrases.

## Code

- Python: package `ratelimit_ref` under `reference/src/`, absolute imports,
  pytest under `reference/tests/`.
- Every limit, URL, port, timeout and threshold goes through `settings.py`.
- Algorithms are pure functions of state, time and cost. Time is passed in.
- Site: `site/sim/` has no framework imports and is tested with Node's
  built-in test runner (TypeScript run directly, imports with the `.ts`
  extension). Light, dark and system themes. This Next.js version differs from
  older ones: read `site/node_modules/next/dist/docs/` before changing routing
  or rendering. Pages are fully static (`ensureStatic = "navigation"` in the
  root layout), and route params are read behind `<Suspense>`.
- A step file marks where a scene goes with `<!-- scene: <scene-slug> -->`.
  Scene slugs are defined in `site/sim/scenes/index.ts`.
- Trap fixtures in `reference/traps/` never name their own flaw; the expected
  findings are in `reference/traps/EXPECTED.md`, and `tests/test_traps.py`
  keeps each trap wrong.
- The site deploys from GitHub: Vercel project `rate-limiter-design-for-agents`
  builds `site/` (with the skill folder beside it) on every push to `main`, and
  production is https://rate-limiter-design-for-agents.vercel.app. A push to
  `main` is a production deploy, so push only when the owner says so.

## Decisions

A load-bearing decision gets a new numbered file in `docs/adr/`. An accepted
ADR is not edited; a later ADR supersedes it.
