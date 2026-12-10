# 0006. Measured metrics and opt-in publishing

- **Status:** Accepted, partly superseded by [workflow ADR-0008](0008-agent-minutes-as-the-only-cost-measure.md) (the `opencode stats --json` and per-period cost parts only; the rest stands)
- **Date:** 2026-12-10
- **Task:** metrics-board
- **Supersedes:** n/a (extends [ADR-0004](0004-starter-suggestions-as-issues.md); amends FLOW-6 and FLOW-7 in AGENTS.md)

## Context
`/metrics` could not say where the workflow wastes time, money and rework: half its numbers were regexes over model-written prose that read as `0` when the wording drifted, `subagent_run` events depended on the delivery lead remembering them, and tokens and cost were not recorded although opencode measures them. The starter maintainer also has no view of how the workflow performs in projects. ADR-0004 allows issues for suggestions only.

## Decision
- Metrics prefer data written by tools: `## Status history`, `events.log`, `red.log`, `verify.log` (written by `bin/verify`). Unparseable prose becomes a `warnings` entry, never a silent zero.
- The plugin records `subagent_run` when a subagent returns (FLOW-6); the lead no longer does.
- FLOW-7 allows tool-measured usage from the official `opencode stats --json` next to artifacts, `events.log`, git and GitHub. `opencode.db` and opencode's HTTP API are not read. Cost is reported per period, never per task.
- `metrics --publish` (manual, after the user confirms a dry-run) posts aggregated numbers as a comment on one issue per project, titled `metrics: <12 hex of SHA-256 of the root commit>`, label `metrics`, in the starter repository. The payload is built from an allowlist (contract C-2): no slugs, titles, blocked reasons, PR numbers, branches, paths, diff sizes, model names or project name.
- The dedupe key in the last comment (`payload-sha`, the payload without `generated_at`) makes republishing the same numbers a no-op, so an issue's comment history is a diff of the numbers over time.
- Any reason the post cannot happen — `gh` missing or broken, not authenticated, no GitHub upstream, a failing `gh` call — degrades to printing title, label and body to post by hand, exit 3. Inside the starter repository itself, publishing is refused (exit 1): it is for projects using the starter.

## Consequences
- Rates stop depending on agents' obedience; undercounts remain possible only where the plugin cannot see a task folder in the prompt.
- A second egress path exists (after `suggest`); it is opt-in, previewed and restricted to numbers.
- Per-task cost stays unknown; per-period cost is partial for providers that report 0.
- The opencode CLI output shape is an external dependency; changes degrade to `cost.available:false`.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Read `opencode.db` | Per-session detail | Internal schema; holds credential tables | Privacy and stability |
| Automatic publish | Complete data | Silent egress | The user wants it manual |
| One issue per publish | Simple | Noise; hard to diff history | Comments on one issue per project |
| Keep recording events in the lead | No plugin change | Depends on obedience | Measured evidence is the point of FLOW-7 |
