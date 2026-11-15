# ADR 0001: The scenario catalog lives inside the skill folder

Status: proposed, 2026-11-15

## Context

The kit has three surfaces (the agent skill, the guide, the visualizer) that
all talk about the same scenarios and algorithms. The skill is copied or
symlinked into other projects, where this repository is not available.

## Decision

Scenarios, algorithms, intake questions, the audit checklist and the blueprint
template live under `skills/rate-limiter-design/`. The guide links to those
files and does not restate their content. The visualizer links to them from
each scene.

## Consequences

- A copied skill folder works on its own.
- A change to a scenario is made in one file, and the guide picks it up through
  the link.
- The guide's chapters are narrative and cannot carry scenario details of their
  own, which keeps them shorter.
