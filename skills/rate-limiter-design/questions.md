# Intake questions

Design mode asks these after reading the target's code, and only the ones the
code did not answer. Each question has a slug so a blueprint can record its
answer. "Leads to" names the step or coverage map entry the answer selects.

| Question | What the code often answers | Leads to |
|---|---|---|
| `what-is-protected`: What is being protected? Several answers are allowed. | Nothing; ask | Servers from floods: `ip-limit-at-the-edge`. Fairness between callers: `identity-limit-one-server`, then `distributed-limit`. A paid allowance: `quota-ledger`. Upstream spend or LLM use: `llm-token-budget`. Credentials, heavy routes, outbound calls and the rest: the matching coverage map entry |
| `who-is-the-caller`: Who is the caller? | Auth middleware, API key tables, session handling | Anonymous: `ip-limit-at-the-edge` only. API key or account: `identity-limit-one-server`. An organization with many users or keys: coverage map entry `org-and-user-hierarchy` |
| `window-and-hardness`: What window does the limit have, and is it hard (reject at the limit) or soft (allow and bill the overage)? | Pricing pages or plan tables in the code, if any | Seconds to minutes: a rate limit. A day or a month: `quota-ledger`, with its hard or soft column |
| `cost-shape`: Is a request's cost fixed, weighted per route, or known only after it finishes? | Routes that stream, call an LLM, run exports | Fixed: cost 1. Weighted: the cost per route in `identity-limit-one-server`. Known afterward: `llm-token-budget` |
| `where-code-runs`: Where does the code run: one server (and how many workers), several instances, serverless or edge functions, Kubernetes, more than one region? | Dockerfile, Procfile, uvicorn or gunicorn flags, Compose, Kubernetes manifests, `vercel.json`, Terraform | One server: `identity-limit-one-server`. Several instances: `distributed-limit`. The others: `distributed-limit` plus coverage map entry `serverless-functions`, `kubernetes` or `multi-region` |
| `what-exists`: What already exists: CDN or WAF, gateway, Redis, Postgres? | Infrastructure files, client libraries in the dependency list, environment variable names | Where `ip-limit-at-the-edge` runs, and which store the counts use |
| `worse-error`: On each limited route, which is worse: rejecting a good request, or admitting one over the limit? | Nothing; ask per route class | The store outage behavior per route in `distributed-limit` (open, closed or local fallback) |
| `scale`: How many active callers, what peak request rate, and what share of traffic comes from the largest caller? | Metrics dashboards if linked; usually ask | The row of the coverage map's scale table, and coverage map entry `hot-key` when one caller dominates |

A question the owner cannot answer gets the kit's default, and the blueprint
says so: the defaults are in each step file and in
[choosing-the-numbers.md](choosing-the-numbers.md).
