# ADR 0001: The catalog lives inside the skill folder

Status: proposed, 2026-11-15

## Context

The kit has two reading surfaces (the agent skill and the site) that describe
the same path steps and situations. The skill is copied or symlinked into
other projects, where this repository is not available.

## Decision

Path steps, the coverage map, intake questions, common checks and the
blueprint template live under `skills/rate-limiter-design/`. The site renders
those files and does not restate their content.

## Consequences

- A copied skill folder works without this repository.
- A change to a step is made in one file, and the site shows it at the next
  build.
- Step files are read by agents and by people, so each one is written to be
  understood without the rest of the repository.
