# ADR 0005: A Next.js site renders the catalog and replaces the guide

Status: proposed, 2026-11-15

## Context

The first draft had a separate guide of six chapters and a static visualizer
page without a build step. The guide would have repeated the catalog in other
words. The owner's frontends are Next.js on Vercel, and the scenes should be
reachable by anyone with a link.

## Decision

`site/` is a Next.js app deployed to Vercel. It renders each path step's
Markdown file as a page with that step's scenes embedded, and renders the
coverage map as a page. The simulation code in `site/sim/` is plain
TypeScript without framework imports. There is no `guide/` folder.

## Consequences

- The deep dive and the agent catalog are the same text.
- The site has dependencies to keep current, which the static page did not.
- Deploying makes the content public, so deployment waits for the owner.
