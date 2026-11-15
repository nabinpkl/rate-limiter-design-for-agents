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

# Switch the edge's per-IP limit between log-only and enforce, without a deploy:
# `just edge-mode log-only` or `just edge-mode enforce`. nginx tests the new
# configuration first and keeps the running one if the test fails.
edge-mode mode:
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{mode}}" in
      log-only) value=on ;;
      enforce) value=off ;;
      *) echo "mode must be log-only or enforce" >&2; exit 1 ;;
    esac
    cd reference
    sed -i.bak "s/^limit_req_dry_run .*;/limit_req_dry_run ${value};/" nginx/enforcement/mode.conf && rm nginx/enforcement/mode.conf.bak
    docker compose exec -T edge nginx -t
    docker compose exec -T edge nginx -s reload
    echo "edge per-IP limit: {{mode}}"
