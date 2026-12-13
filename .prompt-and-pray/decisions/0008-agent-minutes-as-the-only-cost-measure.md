# 0008. Agent minutes as the only cost measure

- **Status:** Proposed
- **Date:** 2026-12-10
- **Task:** agent-minutes
- **Supersedes:** n/a (amends [workflow ADR-0006](0006-measured-metrics-and-publishing.md): the `opencode stats --json` allowance and per-period cost are removed; the rest of 0006 stands)

## Context
Workflow ADR-0006 let FLOW-7 read usage from `opencode stats --json` and report tokens and cost per period. For a user who runs a Claude Code subscription inside opencode those numbers are meaningless: cost reads `0` or cannot be attributed, and a session is not a task, so nothing measured that way can be compared between tasks, tiers or periods. The plugin already recorded one `subagent_run` event per returning subagent, but not how long the run took.

The only measure that is real for every provider and comparable across tasks is how long each agent works. The plugin can measure it itself: `execute.before` and `execute.after` for tool `subagent` share the documented `input` (`agent`, `prompt`), so a start and an end pair by that key, and the wall-clock difference is written as `secs=` on the `subagent_run` line (FLOW-6). Nothing undocumented (a call id, a duration field, the database or the HTTP API) is needed.

Amended in 3.1.0 (starter issue #29): in a live session every run was recorded with `secs=0`. opencode runs subagents in the background: the `subagent` tool returns at once with the child's session ID, so `execute.after` marks the launch, not the end. The run's real start and end come with its subagent job, on the server's `experimental.job.updated` event (`time.started`, `time.completed`, `childSessionID`).

## Decision
- **A background subagent is timed by its job.** When the `subagent` tool returns a child session ID, the plugin remembers the child (agent and the task folder the prompt named) and writes the `subagent_run` when that child's job reaches `completed`, `error` or `cancelled`, with `secs` = job end − job start. Each job is recorded once; a continued subagent's later rounds are jobs of their own. A job whose launch the plugin did not see is recorded only when its location is this checkout. Without the event stream the launch is recorded without `secs` (untimed), never as 0. `metrics` warns about completed runs with `secs=0`.
- A subagent call that returns only when the run ends (older opencode, or a launch that failed) keeps the tool-call timing: the plugin writes `secs=<non-negative integer>` on `subagent_run` when it saw the matching start for `agent` + NUL + `prompt`, first in first out (contract C-3). Calls with different prompts pair exactly; parallel calls with identical agent and prompt may swap their starts, which cannot change any per-role sum. Starts older than 6 h are discarded, and a run without a start is recorded without `secs`, never with a wrong one.
- **Agent minutes are the only measure of effort.** `metrics --json` (contract C-1, schema 2), the text report, the publish payload (contract C-2, schema 2) and the board report the summed `secs` per role — per task and per period — as minutes. Lines without `secs` count as runs and are reported as `untimed` with a warning: they add zero minutes and are never read as zero-minute runs.
- Removed with this decision: the `opencode stats --json` allowance in FLOW-7, the `cost` block and key of C-1, the `--no-cost` flag, and `tokens`/`cost_usd` of C-2. opencode's database, its session content and its API remain forbidden as sources.
- Legacy `events.log` lines stay readable; older starters ignore the extra `secs` token.

## Consequences
- Agent minutes include model waiting and queueing; they measure time spent, not tokens, money or work quality.
- Every number is attributable to a task, a tier and a period, so periods can be compared.
- If a hook does not fire or the plugin restarts mid-run, the line is untimed: visible in `runs` and `untimed`, never a silent zero.
- Consumers of the removed fields must update; the 2.3.0 changelog announces them under "### Updating". The version is MINOR because 2.2.0 shipped the same day and no external consumer is known.
- The cost of the change: `secs` depends on opencode's `experimental.job.updated` event, an experimental API. If it changes shape or disappears, runs become untimed or uncounted, which `metrics` shows; the maintainer verifies it in a live session after opencode upgrades.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Keep cost as an opt-in block | No removal | The numbers are wrong for the target user; two effort measures to explain | YAGNI; the user chose one measure |
| Wrap the subagent tool in a plugin-owned tool | Duration known exactly | Replaces opencode's subagent tool; far larger and riskier | Not worth it for a metric |
| Gap between consecutive `events.log` lines | No plugin state | Measures lead and user time too, not the run | Not the run |
| Read session timestamps from `opencode.db` or the API | Per-session detail | Forbidden by workflow ADR-0006; internal schema | Privacy and stability |
| MAJOR 3.0.0 for the removed fields | Strictly correct | No known consumer; the removal is announced | User decided MINOR 2.3.0 |
