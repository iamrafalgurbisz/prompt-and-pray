# Architecture

## Overview

The ai-workflow starter is not a running service: it is a set of files and tools that live in the repository they drive. A rulebook (`AGENTS.md`, §1–§11) defines the workflow; an opencode plugin enforces part of it; agent, command and procedure definitions drive the stages; bash tools in `.ai-workflow/bin/` do the bookkeeping; and three Node programs compute and display metrics. A project installs the starter with `sync` and keeps it current with `/workflow-update` ([workflow ADR-0002](../.ai-workflow/decisions/0002-agent-driven-development-workflow.md)).

The only process it starts is the board: a read-only local HTTP server on `127.0.0.1` ([workflow ADR-0007](../.ai-workflow/decisions/0007-node-for-board-and-metrics.md)).

## Modules

| Path | Responsibility |
|---|---|
| `AGENTS.md` | The rulebook: rules with IDs and the enforcement tags they carry. Rules exist only here. |
| `.opencode/plugins/ai-workflow.js` | opencode plugin: tool and shell guards, the preflight and dependency gates (FLOW-2, FLOW-10), the toolchain PATH, formatting after edits, the task-folder session context, and the plugin-written events. Also times each subagent call and records `subagent_run` with its duration. |
| `.opencode/lib/guard.mjs` | The list of what the guards block (push to main, force push, `--no-verify`, destructive `rm`, secrets, starter-managed files, …). |
| `.opencode/agents/`, `commands/`, `procedures/` | One file per role, command or procedure; each names the AGENTS.md rules it implements. `/task` and `/resume` are registered from `procedures/` so the plugin can refuse them. |
| `.ai-workflow/bin/` | Bash tools: task lifecycle (`new-task`, `task-status`, `task-event`, `tasks`), checks (`preflight`, `healthcheck`, `red`, `trace-ac`, `verify`, `glossary`, `sec-check`, `deps`, `overlap`, `cleanup-check`), git (`worktree`, `prune-merged`), the board and metrics launchers, and `sync`/`update`. |
| `.ai-workflow/lib/metrics.mjs` | Computes the `metrics --json` document (contract C-1); renders the text report from it. |
| `.ai-workflow/lib/publish.mjs` | Builds the aggregate publish payload from the document through an allowlist (contract C-2). |
| `.ai-workflow/lib/tasks.mjs` | Consumes `bin/tasks --json`; task discovery itself stays in `bin/lib-tasks.sh`. |
| `.ai-workflow/board/server.mjs` | The board server: `node:http`, loopback only, read-only, fixed routes, documents addressed by server-built ids, `Host` check and CSP. |
| `.ai-workflow/board/public/` | The browser app: board, backlog, documents and the Metrics view with hand-written SVG charts. |
| `scripts/` | The commands contract (`format`, `lint`, `typecheck`, `test-fast`, `test`, `build`) plus `check`, which CI runs. `scripts/lib/toolchain.sh` loads version managers for non-interactive shells. |
| `tests/` | The starter's own `node --test` suite; not part of the manifest and never shipped. |
| `docs/` | `PRD.md` (user-owned), this file, `tasks/`, `decisions/` (project ADRs) and `domain/glossary.md`. |

## Data flow

Every task writes into its folder in `docs/tasks/<date>-<slug>/`: `task.md` with the status history (written by `bin/task-status`), the artifacts of each stage, and the tool-written logs. `events.log` is append-only and written only by `bin/task-event` (FLOW-6); `red.log` only by `bin/red`; `verify.log` only by `bin/verify`.

For effort, the plugin is the source: `execute.before` for tool `subagent` stores a start per key `agent` + NUL + `prompt`, and `execute.after` pairs the oldest start, clamps a negative duration to zero and passes `secs` to `task-event`, so the line reads `<epoch> <iso8601> subagent_run role=<agent> status=<completed|error> secs=<n>`. A run with no paired start gets no `secs`. This is the measured input for agent minutes ([workflow ADR-0008](../.ai-workflow/decisions/0008-agent-minutes-as-the-only-cost-measure.md)).

`bin/metrics` runs `.ai-workflow/lib/metrics.mjs`, which reads the task folders, the three logs, git and (unless `--no-gh`) GitHub, and emits the C-1 document. It is schema 2: each roles map is `{runs, failed, secs, untimed}`, and there is no cost block. The text report is rendered from that document, so report, board and publishing cannot disagree. The board server runs `bin/metrics --json` instead of importing the module; `publish.mjs` builds the C-2 payload from the same document, by allowlisting fields rather than filtering private ones.

Agent minutes are the only measure of effort: summed `secs` per role, per task and per period, shown in whole minutes. A run without `secs` counts in `runs` and `untimed`, contributes zero minutes and raises a warning naming the task — it is never read as a zero-minute run. opencode's database, session content and HTTP API are never read (FLOW-7, amended by [workflow ADR-0008](../.ai-workflow/decisions/0008-agent-minutes-as-the-only-cost-measure.md)).

## Data storage

Files in the repository, nothing else: task artifacts and logs, ADRs, the glossary, backlog items and the starter manifest. The repository holds no database and no cache; the board's port file and the `gh` cache live under `~/.cache/ai-workflow/`. `docs/tasks/.gitignore` re-includes `events.log` and `red.log` so evidence is committed with its task.

## External integrations

- **git** — branches, worktrees, commits and merge state of task branches.
- **GitHub (`gh`)** — PR state, merge times and diff sizes for metrics; PR creation; `suggest` and publishing open or comment on issues.
- **opencode** — the host of agents, commands and the plugin; the plugin uses only the documented hook fields (`tool`, `input`, `status`) for timing.
- **`jq` and bash ≥ 4** — required by the bash tools.

## Runtime & deployment

Node 20 or newer is required for `metrics`, `metrics --publish` and the board; everything else is bash ([workflow ADR-0007](../.ai-workflow/decisions/0007-node-for-board-and-metrics.md)). Starter files are installed by `bin/sync` and replaced by `bin/update`/`/workflow-update`, which records the installed version in `.ai-workflow/lock`; files listed in `.ai-workflow/manifest` are read-only in a project. CI runs `scripts/check`, the quality gate that `bin/verify` also drives per task.

## Cross-cutting concerns

- **Evidence over self-reports** (FLOW-7): every number comes from artifacts, tool-written logs, git, GitHub or the plugin's measured durations; agents never rate themselves.
- **Privacy of publishing** ([workflow ADR-0006](../.ai-workflow/decisions/0006-measured-metrics-and-publishing.md)): the payload is built from an allowlist and never contains slugs, titles, reasons, paths, PR numbers, model names or the project name; nothing is sent without an explicit yes.
- **Safety** (SAFE-1–SAFE-3): `.opencode/lib/guard.mjs` and the `opencode.json` permissions block destructive git, secret access and edits to starter-managed files; they are a safety net, not a sandbox.
- **Time and attribution**: stage, blocked and waiting time come from the status history; effort comes from agent minutes, which are attributable to a task, unlike a session.
