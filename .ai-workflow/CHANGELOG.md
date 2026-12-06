# ai-workflow changelog

Versions of the starter itself. `/update` shows the entries between the installed and the new version.
Semver: MAJOR = breaking change to the workflow, the commands contract or file layout (read before updating);
MINOR = new capability; PATCH = fixes and wording.

## 1.4.0 — 2026-12-06
- **Issue mirror** (GIT-7): issue tasks get a comment when the plan is ready, when blocked, and when the PR opens.
- **`/triage`** (KB-11): checks open issues against the PRD (goal/capability/flow served, non-goal or flow conflicts, missing info) and labels/comments only after confirmation.
- **Follow-ups → issues** (AUTO-6): follow-ups are checkboxes in the report; ticked ones are filed as issues by `/address-review`, or by `/cleanup` once the PR is merged.
- Issue template gains a "PRD link" section.

## 1.3.0 — 2026-12-06
- **Workflow metrics** (FLOW-7): `/metrics` and `.ai-workflow/bin/metrics` derive flow times, first-pass rates, rework, escaped defects and size from artifacts, `events.log`, git and GitHub. No self-reported numbers. Every PR report includes the task's metrics.
- **Events** (FLOW-6): `.ai-workflow/bin/task-event` appends timestamped events to `<task>/events.log`. The orchestrator records them at each checkpoint, phase, block and PR. `new-task` records `started`.
- `task.md` gets `fixes:` (the earlier task whose defect this one fixes) to count escaped defects.

## 1.2.0 — 2026-12-06
- **One rulebook:** every workflow rule lives in AGENTS.md with a stable ID (ROLE, FLOW, AUTO, TEST, SEC, GIT, CODE, KB, DOD, CMD, SAFE, COMM) and an enforcement tag. Agents and skills declare which rules they implement and define no rules of their own. §13 overrides name the rule they override.
- **`/task` hard gate:** a `UserPromptSubmit` hook (`task-gate.sh`) blocks `/task` while `.ai-workflow/bin/preflight` fails.
- **`/healthcheck`** plus `.ai-workflow/bin/healthcheck`: a read-only check of tools, starter installation (checksums of managed files), rulebook consistency (unique IDs, no dangling references), PRD and stack readiness, the commands contract, hooks (with smoke tests), permissions, the knowledge base, tasks and CI.
- `sync` writes `.ai-workflow/checksums` so healthcheck can detect local edits to starter files.

## 1.1.0 — 2026-12-06
- **PRD required:** `docs/PRD.md` is written with the user in `/bootstrap`, together with the stack. `/task` refuses to start without it (`.ai-workflow/bin/preflight`). Agents read the PRD on every task, the plan has a "PRD alignment" section, unflagged non-goals are blockers, and agents only *propose* PRD changes.
- **PRD user flows (required):** a "User flows" section (`F-n`, steps joined by →) is checked by preflight. Specs name the flow steps they implement; plan review blocks changes that silently break a flow.
- **docs/architecture.md:** starts empty. The architect adds an "Update docs/architecture.md" step as the last implementation step on structural changes; the developer writes it before verification and review; the code-reviewer checks it against the diff; `/cleanup` removes stale references.
- **`/update` is forced:** starter files and the AI-WORKFLOW block are always overwritten with upstream. Removed: preview/dry-run, changelog comparison, 3-way merge, `.local` backups and conflict handling.

## 1.0.1 — 2026-12-06
- Fix: remove `Write(...)` ask rules from `.claude/settings.json`; they never match (the `Edit(...)` rules cover all file edits).

## 1.0.0 — 2026-12-06
- Initial release: orchestrator + 6 subagents, BDD with test budget and `trace-ac`, two checkpoints,
  guard hooks, commands contract with `/bootstrap`, ADR/glossary/lessons/`/cleanup`, `/update` with managed block in AGENTS.md.
