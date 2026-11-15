# Task surface for rate-limiter-design-for-agents.
# Recipes are added with the code they run (see docs/plans/v0.md).

default:
    @just --list

# Every test: Python reference, edge key functions, site simulation.
test:
    cd reference && uv run pytest -q
    cd reference && node --test nginx/client_keys.test.mjs
    cd site && pnpm test

# Tests, type checks, lint and a production build of the site.
check: test
    cd site && pnpm exec next typegen && pnpm exec tsc --noEmit
    cd site && pnpm lint
    cd site && pnpm build

# Local stack: nginx edge on http://localhost:8080 in front of the reference api.
dev:
    cd reference && docker compose up -d --build --wait

# Stop the local stack.
down:
    cd reference && docker compose down

# Site dev server on http://localhost:3000.
site:
    cd site && pnpm dev

# Layout sweep of the site (taste:frontend-layout-sweep). Needs `pnpm start -p 3100` in site/
# and Chrome with --remote-debugging-port=9222.
sweep sweep_script:
    cd site && node {{sweep_script}} --scenario ./layout.sweep.mjs --shots

# Measured run for the ip-limit-at-the-edge step: one flood, rejected at the edge, then in the app.
measure-edge:
    cd reference && docker compose --profile tools build -q && uv run python -m loadtest.measure_edge
