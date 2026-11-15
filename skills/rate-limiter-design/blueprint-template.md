# Blueprint and audit report templates

Design mode writes a blueprint; audit mode writes an audit report. Both are
written into the target project, where its AGENTS.md says design documents go,
or else at `docs/rate-limiting.md`. Both record the intake answers and the date,
so a later run can see what changed.

## Blueprint

```markdown
# Rate limiting design: <system name>

Date: <YYYY-MM-DD>. Made with the rate-limiter-design skill.

## Intake answers

| Question | Answer | From |
|---|---|---|
| what-is-protected | ... | code / owner / kit default |
| who-is-the-caller | ... | ... |
| window-and-hardness | ... | ... |
| cost-shape | ... | ... |
| where-code-runs | ... | ... |
| what-exists | ... | ... |
| worse-error | ... | ... |
| scale | ... | ... |

## Steps that apply

For each step: why it applies, and its blueprint adapted to this system.

## Situations the kit does not cover

For each matching coverage map entry: "The kit does not cover <entry slug>."
Quote the entry's When and Changes lines, then say which built parts its
Reuse line applies here.

## Limits

| Limit | Key | Algorithm and where it runs | Number | Reason (source, data, date) | Review on |
|---|---|---|---|---|---|

## Checks applied

Every check of these classes, from each matched step and the common checks:
standing-bypass, blocks-legitimate-callers, wrong-charge. Then the
concurrency-slip and scale-or-attack-only checks whose conditions hold.

| Check | Class | How this design meets it |
|---|---|---|

## Revisit when

The concurrency-slip and scale-or-attack-only checks not applied, each with the
condition that makes it needed.

| Check | Class | Needed when |
|---|---|---|

## Overshoot bound

The most a caller can exceed each limit by, as a number.
```

## Audit report

```markdown
# Rate limiting audit: <system name>

Date: <YYYY-MM-DD>. Made with the rate-limiter-design skill. Code read at
<commit or "working tree">.

## Summary

Which of the seven invariants hold, which do not, and which cannot be verified
from the code. Then the count of findings per class.

## Findings

Sorted by class, most severe first. One row per check that applies.

| Check | Class | Verdict | Evidence | Fix |
|---|---|---|---|---|

Verdicts: met, missed, not applicable, cannot verify from the code. For
"cannot verify", the Evidence column holds the question to ask the owner (for
example "Show the CDN rate limiting rule for /api/*"). A missed
scale-or-attack-only check on a system below its condition is reported as
"not needed yet" with the condition.

## Library defaults read

For each limiter library or proxy in use: where its state lives, what it does
when its store fails, its store timeout, how it finds the client address, its
rejection status and headers, and whether it waits or rejects.

## Situations the kit does not cover

Coverage map entries that match the system and that no code handles.
```
